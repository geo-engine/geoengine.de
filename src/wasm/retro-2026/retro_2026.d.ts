/* tslint:disable */
/* eslint-disable */

/**
 * All coordinates are in degrees, distances in km and times in seconds.
 */
export class Mission {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Takes a photo and returns the indices of all newly captured stations.
     */
    capture(): Uint32Array;
    /**
     * Outline of the visible area as a closed ring `[lon, lat, lon, lat, …]`.
     */
    footprint(): Float64Array;
    /**
     * `stations` is `[lon, lat, lon, lat, …]`.
     */
    constructor(lon: number, lat: number, stations: Float64Array | number[]);
    /**
     * Forgets all captured stations.
     */
    restart(): void;
    /**
     * Flies to the nearest open station. Returns whether it has arrived.
     */
    step_autopilot(seconds: number): boolean;
    /**
     * Advances the game with thrust to the east (`x`) and to the north (`y`).
     * Without thrust, the satellite glides to a halt.
     */
    step(seconds: number, x: number, y: number): void;
    /**
     * Advances the game while flying to a point and braking there.
     */
    step_towards(seconds: number, lon: number, lat: number): void;
    stop(): void;
    /**
     * Velocity to the east between -1 and 1.
     */
    readonly drift: number;
    readonly is_complete: boolean;
    readonly lat: number;
    readonly lon: number;
    /**
     * Compass direction to the nearest open station in degrees.
     */
    readonly nearest_direction: number;
    /**
     * Infinite if there is no open station.
     */
    readonly nearest_distance_km: number;
    /**
     * Index of the nearest open station.
     */
    readonly nearest: number | undefined;
    /**
     * Number of open stations that a photo would capture now.
     */
    readonly stations_in_view: number;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_mission_free: (a: number, b: number) => void;
    readonly mission_capture: (a: number) => [number, number];
    readonly mission_drift: (a: number) => number;
    readonly mission_footprint: (a: number) => [number, number];
    readonly mission_is_complete: (a: number) => number;
    readonly mission_lat: (a: number) => number;
    readonly mission_lon: (a: number) => number;
    readonly mission_nearest: (a: number) => number;
    readonly mission_nearest_direction: (a: number) => number;
    readonly mission_nearest_distance_km: (a: number) => number;
    readonly mission_new: (a: number, b: number, c: number, d: number) => number;
    readonly mission_restart: (a: number) => void;
    readonly mission_stations_in_view: (a: number) => number;
    readonly mission_step: (a: number, b: number, c: number, d: number) => void;
    readonly mission_step_autopilot: (a: number, b: number) => number;
    readonly mission_step_towards: (a: number, b: number, c: number, d: number) => void;
    readonly mission_stop: (a: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
