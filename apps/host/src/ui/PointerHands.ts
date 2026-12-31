import { type MinigameId, type PlayerSummary, clamp, isValidMinigameId } from '@airsports/protocol';
import type { HubPointerView } from './hudState.js';

export interface PointerTarget {
  hoveredGameId: MinigameId | null;
  hoveredTarget: string | null;
}

const NO_TARGET: PointerTarget = { hoveredGameId: null, hoveredTarget: null };

export const HUB_HAND_ATTR = 'hub-hand';

/** CSS transform that puts the fingertip of a hand on its normalized position. */
export function handTransform(
  { x, y, tiltRad }: { x: number; y: number; tiltRad: number },
  viewportW: number,
  viewportH: number,
): string {
  const px = x * viewportW - 11.5;
  const py = y * viewportH - 5.6;
  return `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) rotate(${tiltRad.toFixed(3)}rad)`;
}

interface PointerState extends PointerTarget {
  x: number;
  y: number;
  tiltRad: number;
  /** Smoothed values, written straight to the hand's GPU transform. */
  displayX: number;
  displayY: number;
  displayTiltRad: number;
  visible: boolean;
}

interface HubRect extends PointerTarget {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const datasetKey = (attr: string): string =>
  attr.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

/** The gloved hands players move with their phones: position, hub hit testing and DOM transforms. */
export class PointerHands {
  private readonly pointers = new Map<string, PointerState>();
  private readonly handEls = new Map<string, HTMLElement>();
  private handAttr = '';
  private hubRects: HubRect[] | null = null;
  private viewportW = 1280;
  private viewportH = 720;

  constructor() {
    this.invalidateLayout();
    window.addEventListener('resize', () => this.invalidateLayout());
  }

  /** Gives every new player a staggered starting position and forgets those who left for good. */
  public syncPlayers(players: readonly PlayerSummary[]): void {
    for (const id of [...this.pointers.keys()]) {
      if (!players.some((p) => p.playerId === id)) this.pointers.delete(id);
    }
    players.forEach((p, idx) => {
      if (this.pointers.has(p.playerId)) return;
      const x = clamp(0.35 + (idx % 2) * 0.25, 0.1, 0.9);
      const y = clamp(0.38 + Math.floor(idx / 2) * 0.18, 0.15, 0.8);
      this.pointers.set(p.playerId, {
        x,
        y,
        tiltRad: 0,
        displayX: x,
        displayY: y,
        displayTiltRad: 0,
        visible: true,
        ...NO_TARGET,
      });
    });
  }

  public hoveredGame(playerId: string): MinigameId | null {
    return this.pointers.get(playerId)?.hoveredGameId ?? null;
  }

  /** Records a phone pose. Returns whether the hand appeared, vanished or changed target. */
  public move(
    playerId: string,
    pose: { x: number; y: number; tiltRad: number; visible: boolean },
    target: PointerTarget = NO_TARGET,
  ): { visibilityChanged: boolean; targetChanged: boolean } {
    const prev = this.pointers.get(playerId);
    this.pointers.set(playerId, {
      x: pose.x,
      y: pose.y,
      tiltRad: pose.tiltRad,
      displayX: prev?.displayX ?? pose.x,
      displayY: prev?.displayY ?? pose.y,
      displayTiltRad: prev?.displayTiltRad ?? pose.tiltRad,
      visible: pose.visible,
      ...target,
    });
    return {
      visibilityChanged: prev?.visible !== pose.visible,
      targetChanged:
        prev?.hoveredGameId !== target.hoveredGameId ||
        prev?.hoveredTarget !== target.hoveredTarget,
    };
  }

  public views(players: readonly PlayerSummary[]): HubPointerView[] {
    return players.flatMap((p) => {
      const ptr = this.pointers.get(p.playerId);
      if (!p.connected || !ptr) return [];
      return {
        playerId: p.playerId,
        slot: p.slot,
        name: p.name,
        characterId: p.characterId,
        themeColor: p.themeColor,
        x: ptr.displayX,
        y: ptr.displayY,
        tiltRad: ptr.displayTiltRad,
        visible: ptr.visible,
        hoveredGameId: ptr.hoveredGameId,
        hoveredTarget: ptr.hoveredTarget,
      };
    });
  }

  // -------------------------------------------------------------- hub hit testing

  /** Rectangles are measured once per layout, not on every pose. */
  public invalidateLayout(): void {
    this.hubRects = null;
    this.viewportW = window.innerWidth || 1280;
    this.viewportH = window.innerHeight || 720;
  }

  private measure(attr: string, toTarget: (value: string | undefined) => PointerTarget | null): HubRect[] {
    const rects: HubRect[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(`[data-${attr}]`)) {
      const { left, right, top, bottom, width, height } = el.getBoundingClientRect();
      const target = toTarget(el.dataset[datasetKey(attr)]);
      if (target && width > 0 && height > 0) rects.push({ left, right, top, bottom, ...target });
    }
    return rects;
  }

  public hitTest(xNorm: number, yNorm: number): PointerTarget {
    this.hubRects ??= [
      ...this.measure('hub-target', (hoveredTarget) => ({
        hoveredGameId: null,
        hoveredTarget: hoveredTarget ?? null,
      })),
      ...this.measure('hub-game', (id) =>
        isValidMinigameId(id) ? { hoveredGameId: id, hoveredTarget: null } : null,
      ),
    ];
    const px = clamp(xNorm, 0, 1) * this.viewportW;
    const py = clamp(yNorm, 0, 1) * this.viewportH;
    const hit = this.hubRects.find(
      (r) => px >= r.left && px <= r.right && py >= r.top && py <= r.bottom,
    );
    return hit ? { hoveredGameId: hit.hoveredGameId, hoveredTarget: hit.hoveredTarget } : NO_TARGET;
  }

  /** Re-evaluates still hands after the layout moved under them. */
  public refreshTargets(): boolean {
    let changed = false;
    for (const ptr of this.pointers.values()) {
      if (!ptr.visible) continue;
      const hit = this.hitTest(ptr.x, ptr.y);
      if (ptr.hoveredGameId === hit.hoveredGameId && ptr.hoveredTarget === hit.hoveredTarget) continue;
      Object.assign(ptr, hit);
      changed = true;
    }
    return changed;
  }

  // -------------------------------------------------------------- DOM hands

  /** Forgets the hand elements, e.g. when the HUD that owns them is about to be replaced. */
  public detach(): void {
    this.handEls.clear();
    this.handAttr = '';
  }

  /** Looks up the `data-<attr>` hands after a render and puts them in place at once. */
  public attach(attr: string, dt: number): void {
    this.handEls.clear();
    this.handAttr = attr;
    for (const el of document.querySelectorAll<HTMLElement>(`[data-${attr}]`)) {
      const id = el.dataset[datasetKey(attr)];
      if (id) this.handEls.set(id, el);
    }
    this.applyTransforms(dt, true);
  }

  public animate(attr: string, dt: number): void {
    if (this.handAttr !== attr) this.attach(attr, dt);
    else this.applyTransforms(dt, false);
  }

  private applyTransforms(dt: number, force: boolean): void {
    const alpha = force ? 1 : 1 - Math.exp(-32 * dt);
    for (const [playerId, el] of this.handEls) {
      const ptr = this.pointers.get(playerId);
      if (!ptr || !ptr.visible) continue;
      const dx = ptr.x - ptr.displayX;
      const dy = ptr.y - ptr.displayY;
      const dtilt = ptr.tiltRad - ptr.displayTiltRad;
      const moved = Math.abs(dx) > 0.0004 || Math.abs(dy) > 0.0004 || Math.abs(dtilt) > 0.002;
      if (!force && !moved) continue;
      ptr.displayX = Math.abs(dx) <= 0.0004 ? ptr.x : ptr.displayX + dx * alpha;
      ptr.displayY = Math.abs(dy) <= 0.0004 ? ptr.y : ptr.displayY + dy * alpha;
      ptr.displayTiltRad =
        Math.abs(dtilt) <= 0.002 ? ptr.tiltRad : ptr.displayTiltRad + dtilt * alpha;
      el.style.transform = handTransform(
        { x: ptr.displayX, y: ptr.displayY, tiltRad: ptr.displayTiltRad },
        this.viewportW,
        this.viewportH,
      );
    }
  }
}
