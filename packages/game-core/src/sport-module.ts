/**
 * Generic SportModule contract completely decoupled from Three.js, DOM, and networking.
 * Future sports (Tennis, Golf, Darts, Archery) implement this interface to plug into
 * the same Host renderer shell, Lobby/Room manager, and Controller transport.
 */
export interface SportModule<TConfig, TInput, TSnapshot, TEvent> {
  readonly id: string;
  readonly name: string;
  init(config?: TConfig): Promise<void>;
  reset(config?: TConfig): void;
  applyInput(input: TInput): void;
  step(dtSeconds: number): void;
  getSnapshot(): TSnapshot;
  drainEvents(): TEvent[];
  dispose(): void;
}
