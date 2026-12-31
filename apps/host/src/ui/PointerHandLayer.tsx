import { getThemeColorById } from '@airsports/protocol';
import { FoodIcon } from './HubArtwork.js';
import type { HubPointerView } from './hudState.js';
import { handTransform } from './PointerHands.js';

const HAND_OUTLINE =
  'M20 34V11c0-4 3-7 7-7s7 3 7 7v17h4c3.5 0 6 2.5 6 6v2h3c3.5 0 6 2.5 6 6v3c3 0 5.5 2.5 5.5 5.5v10c0 9-7.5 16.5-16.5 16.5H28c-7 0-12.5-4.5-15.5-11L6.5 48c-1.8-3.8-.5-8.2 3-9.8 3.2-1.5 6.8-.4 8.7 2.5L20 43.5V34z';

/**
 * White gloved hands ("manine") outlined in the player's colour. After each render `PointerHands`
 * moves the `data-<attr>` elements directly, without going through Preact.
 */
export function PointerHandLayer({
  pointers,
  attr,
}: {
  pointers: readonly HubPointerView[];
  attr: string;
}) {
  return (
    <div class="pointer-events-none fixed inset-0 z-40 overflow-hidden">
      {pointers
        .filter((ptr) => ptr.visible)
        .map((ptr) => {
          const { hex } = getThemeColorById(ptr.themeColor);
          return (
            <div
              key={ptr.playerId}
              {...{ [`data-${attr}`]: ptr.playerId }}
              class="absolute left-0 top-0 will-change-transform"
              style={{
                transform: handTransform(ptr, window.innerWidth || 1280, window.innerHeight || 720),
              }}
            >
              <div class="relative w-12 h-14">
                <svg viewBox="0 0 64 76" class="w-full h-full">
                  <path d={HAND_OUTLINE} transform="translate(1.5 3)" fill="rgba(15,23,42,0.22)" />
                  <path
                    d={HAND_OUTLINE}
                    fill="#ffffff"
                    stroke={hex}
                    stroke-width="4.5"
                    stroke-linejoin="round"
                  />
                  <path
                    d="M27 32v10M35 33v9M43 37v7"
                    stroke={hex}
                    stroke-width="2.5"
                    stroke-linecap="round"
                    opacity="0.55"
                  />
                </svg>
                <div
                  class="absolute -bottom-1 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full text-white text-[9px] font-black flex items-center gap-0.5 shadow-md whitespace-nowrap border border-white"
                  style={{ backgroundColor: hex }}
                >
                  <span>P{ptr.slot}</span>
                  <FoodIcon id={ptr.characterId} className="w-3.5 h-3.5" />
                </div>
              </div>
            </div>
          );
        })}
    </div>
  );
}
