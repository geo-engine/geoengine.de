import {
    Map as MapLibre,
    Marker,
    setWorkerUrl,
    type FlyToOptions,
    type GeoJSONSource,
    type GeoJSONSourceSpecification,
    type JumpToOptions,
    type LngLatLike,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import init, {Mission} from '../../wasm/retro-2026/retro_2026.js';
import borders from './germany.json';

// MapLibre can't find its worker on its own when it is bundled by Vite
setWorkerUrl(workerUrl);

interface Station {
    title: string;
    place: string;
    center: [number, number];
    zoom: number;
}

interface Config {
    lang: string;
    messages: Record<string, string>;
    stations: Station[];
}

type Mode = 'intro' | 'moving' | 'flying' | 'story' | 'finale';

const START: [number, number] = [11.3, 50.9];
/** Height of the satellite above its ground point in pixels. */
const ALTITUDE = 120;
const PITCH = 35;
/** How quickly the camera follows the satellite, in 1/s. */
const CAMERA_RESPONSE = 5;

const KEYS: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, 1],
    ArrowDown: [0, -1],
    KeyA: [-1, 0],
    KeyD: [1, 0],
    KeyW: [0, 1],
    KeyS: [0, -1],
};

const element = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const all = <T extends HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)];
const root = document.documentElement;

export function startGame() {
    const play = element('play');
    const showPage = () => {
        root.classList.remove('playing');
        scrollTo(0, 0);
    };

    if (!root.classList.contains('playing')) return;

    all('.show-list').forEach((button) =>
        button.addEventListener('click', () => {
            play.hidden = false;
            showPage();
        }),
    );
    play.addEventListener('click', () => root.classList.add('playing'));

    run().catch((error) => {
        console.error(error);
        play.hidden = true;
        element('failed').hidden = false;
        showPage();
    });
}

async function run() {
    const {lang, messages, stations}: Config = JSON.parse(element('game').dataset.config!);
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const narrow = matchMedia('(max-width: 40rem)');
    const number = new Intl.NumberFormat(lang, {maximumFractionDigits: 0});
    const text = (key: string, values: Record<string, string | number> = {}) =>
        messages[key].replace(/\{(\w+)\}/g, (_, name) => String(values[name]));

    await init();
    const mission = new Mission(...START, new Float64Array(stations.flatMap(({center}) => center)));

    const story = element('story');
    const finale = element('finale');
    const message = element('message');
    const autopilotButton = element('autopilot');
    const articles = all('.station');
    const albumButtons = all<HTMLButtonElement>('#progress [data-album]');

    let mode: Mode = 'intro';
    let autopilot = false;
    let shots = 0;
    let notice = {text: '', until: 0};
    const pressed = new Set<string>();
    let pointer: {x: number; y: number} | undefined;
    let camera = {lon: START[0], lat: START[1]};
    /** The stations of the open story and which of them is shown. */
    let album = {indices: [] as number[], position: 0, isNew: false};

    // --- MAP ---

    const map = new MapLibre({
        container: 'map',
        style: {
            version: 8,
            projection: {type: 'globe'},
            sky: {'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.8, 5, 0.6, 7, 0]},
            sources: {
                // Only the 2016 edition may be used commercially (CC BY 4.0)
                satellite: {
                    type: 'raster',
                    tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'],
                    tileSize: 256,
                    maxzoom: 14,
                    attribution:
                        '<a href="https://cloudless.eox.at" target="_blank" rel="noopener">EOxCloudless https://cloudless.eox.at</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 &amp; 2017), <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>',
                },
                borders: {type: 'geojson', data: borders as GeoJSONSourceSpecification['data']},
                footprint: {type: 'geojson', data: {type: 'FeatureCollection', features: []}},
            },
            layers: [
                {id: 'background', type: 'background', paint: {'background-color': '#0b1c2c'}},
                {
                    id: 'satellite',
                    type: 'raster',
                    source: 'satellite',
                    paint: {'raster-brightness-min': 0.1, 'raster-contrast': 0.15, 'raster-saturation': 0.3},
                },
                {
                    id: 'borders',
                    type: 'line',
                    source: 'borders',
                    paint: {'line-color': '#fff', 'line-opacity': ['interpolate', ['linear'], ['zoom'], 8, 0.55, 10, 0], 'line-width': 1.2},
                },
                {id: 'footprint', type: 'line', source: 'footprint', paint: {'line-color': '#fff', 'line-width': 2.5}},
            ],
        },
        center: [-25, 25],
        zoom: narrow.matches ? 0.9 : 1.9,
        interactive: false,
        attributionControl: {compact: true},
    });

    // One pin for all stations of a place
    const pins = Map.groupBy(stations.keys(), (i) => stations[i].place);
    const pinElements = [...pins].map(([place, indices]) => {
        const pin = document.createElement('div');
        pin.className = 'pin';
        pin.textContent = indices.length > 1 ? `${place} ×${indices.length}` : place;
        // names of close places must not cover each other
        const below = [...pins.keys()].some((other) => {
            const [a, b] = [stations[indices[0]].center, stations[pins.get(other)![0]].center];
            return other !== place && Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.4 && a[1] < b[1];
        });
        pin.classList.toggle('below', below);
        new Marker({element: pin, anchor: below ? 'top' : 'bottom', opacityWhenCovered: '0'})
            .setLngLat(stations[indices[0]].center as LngLatLike)
            .addTo(map);
        return {pin, indices};
    });

    const flightCamera = () => ({
        center: [camera.lon, camera.lat] as [number, number],
        // the scale of the globe would change with the latitude otherwise
        zoom: (narrow.matches ? 6.3 : 6.7) + Math.log2(Math.cos((camera.lat * Math.PI) / 180) / Math.cos((51 * Math.PI) / 180)),
        pitch: PITCH,
        bearing: 0,
    });

    function moveTo(target: FlyToOptions & JumpToOptions, duration: number): Promise<void> {
        map.stop();
        return new Promise((resolve) => {
            map.once('moveend', () => resolve());
            if (reducedMotion) map.jumpTo(target);
            else map.flyTo({...target, duration, essential: true});
        });
    }

    function setFootprint(visible: boolean) {
        const ring = visible ? pairs(mission.footprint()) : [];
        map.getSource<GeoJSONSource>('footprint')?.setData({
            type: 'Feature',
            properties: {},
            geometry: {type: 'LineString', coordinates: ring},
        });
        return ring;
    }

    // --- DRAWING ---

    function setMode(next: Mode) {
        mode = next;
        element('game').dataset.mode = next;
    }

    function drawSatellite() {
        const ring = setFootprint(true).map((point) => map.project(point));
        const {x, y} = map.project([mission.lon, mission.lat]);
        const left = ring.reduce((a, b) => (b.x < a.x ? b : a));
        const right = ring.reduce((a, b) => (b.x > a.x ? b : a));
        element('beam').setAttribute('points', `${x},${y - ALTITUDE + 25} ${left.x},${left.y} ${right.x},${right.y}`);
        element('craft').setAttribute('transform', `translate(${x} ${y - ALTITUDE}) rotate(${mission.drift * 14})`);
    }

    function drawHud(now: number) {
        const nearest = mission.nearest;
        if (nearest === undefined) return;
        const {place} = stations[nearest];
        const distance = number.format(mission.nearest_distance_km);
        const inView = mission.stations_in_view;

        setText(element('target'), place);
        setText(element('distance'), `${distance} km`);
        element('arrow').setAttribute('transform', `rotate(${mission.nearest_direction})`);
        element('game').classList.toggle('in-view', inView > 0);

        if (notice.until > now) setText(message, notice.text);
        else if (autopilot) setText(message, text('autopilot', {place}));
        else if (inView > 1) setText(message, text('multi', {count: inView}));
        else if (inView === 1) setText(message, text('ready', {place}));
        else setText(message, text('fly', {place}));
    }

    const isCaptured = (i: number) => !albumButtons[i].disabled;

    function drawProgress() {
        const captured = stations.filter((_, i) => isCaptured(i)).length;
        setText(element('count'), `${captured}/${stations.length}`);
        pinElements.forEach(({pin, indices}) => pin.classList.toggle('done', indices.every(isCaptured)));
    }

    // --- STORIES ---

    async function openStories(indices: number[], isNew: boolean) {
        album = {indices, position: 0, isNew};
        finale.hidden = true;
        await showStory(4000);
    }

    async function showStory(duration: number) {
        const {indices, position, isNew} = album;
        const station = stations[indices[position]];
        setMode('moving');
        story.hidden = true;
        setFootprint(false);

        await moveTo(
            {
                center: station.center,
                zoom: station.zoom,
                pitch: 45,
                bearing: 0,
                // keep the place visible next to the story
                offset: narrow.matches ? [0, -innerHeight * 0.32] : [-Math.min(innerWidth * 0.18, 240), 0],
            },
            duration,
        );

        setText(
            element('caught'),
            !isNew
                ? text('album')
                : indices.length > 1
                  ? text('caughtMulti', {index: position + 1, count: indices.length})
                  : text('caught'),
        );
        element('story-content').replaceChildren(...[...articles[indices[position]].childNodes].map((node) => node.cloneNode(true)));
        const isLast = position === indices.length - 1;
        element('previous').hidden = position === 0;
        element('next').hidden = isLast;
        const close = element('close');
        close.hidden = !isLast;
        setText(close, mission.is_complete ? close.dataset.finish! : close.dataset.continue!);

        setMode('story');
        story.hidden = false;
        story.scrollTop = 0;
        story.focus({preventScroll: true});
    }

    function turnPage(step: number) {
        album.position += step;
        showStory(1500);
    }

    async function closeStories() {
        story.hidden = true;
        if (mission.is_complete) {
            showFinale();
        } else {
            await takeOff(2200);
        }
    }

    function showFinale() {
        // fewer photos than places means that somebody looked for places that fit into one photo
        const few = shots < pinElements.length - 1;
        element('summary').textContent = `${text('finale', {count: stations.length, shots})} ${text(few ? 'perfect' : 'better')}`;
        setMode('finale');
        finale.hidden = false;
        finale.scrollTop = 0;
        finale.focus({preventScroll: true});
        moveTo({center: [10.3, 50.6], zoom: narrow.matches ? 4.4 : 5.2, pitch: 0, bearing: 0}, 3000);
    }

    // --- PLAYING ---

    async function takeOff(duration: number) {
        setMode('moving');
        await moveTo({...flightCamera(), offset: [0, 0]}, duration);
        releaseControls();
        setMode('flying');
    }

    function setAutopilot(on: boolean) {
        autopilot = on;
        autopilotButton.setAttribute('aria-pressed', String(on));
    }

    function releaseControls() {
        pressed.clear();
        pointer = undefined;
    }

    function shoot() {
        if (mode !== 'flying') return;
        shots++;
        if (!reducedMotion) {
            element('flash').animate([{opacity: 0.85}, {opacity: 0}], {duration: 450, easing: 'ease-out'});
        }

        const captured = [...mission.capture()];
        if (captured.length === 0) {
            const values = {place: stations[mission.nearest!].place, distance: number.format(mission.nearest_distance_km)};
            notice = {text: text('missed', values), until: performance.now() + 2500};
            return;
        }
        mission.stop();
        captured.forEach((i) => (albumButtons[i].disabled = false));
        drawProgress();
        openStories(captured, true);
    }

    function restart() {
        mission.restart();
        shots = 0;
        setAutopilot(false);
        albumButtons.forEach((button) => (button.disabled = true));
        finale.hidden = true;
        drawProgress();
        takeOff(2500);
    }

    async function share() {
        const data = {title: document.title, url: location.href};
        try {
            if (navigator.share) {
                await navigator.share(data);
            } else {
                await navigator.clipboard.writeText(data.url);
                setText(element('share'), text('copied'));
            }
        } catch (error) {
            // closing the share dialog is reported as an error, too
            if ((error as Error).name !== 'AbortError') console.error(error);
        }
    }

    let last = performance.now();
    function frame(now: number) {
        // skip long pauses, e.g. when the tab was in the background
        const seconds = Math.min((now - last) / 1000, 0.1);
        last = now;
        if (mode === 'flying' && root.classList.contains('playing')) {
            let arrived = false;
            if (autopilot) {
                arrived = mission.step_autopilot(seconds);
            } else if (pointer) {
                const {lng, lat} = map.unproject([pointer.x, pointer.y]);
                mission.step_towards(seconds, lng, lat);
            } else {
                const directions = [...pressed].map((code) => KEYS[code]);
                const sum = (axis: 0 | 1) => Math.sign(directions.reduce((total, direction) => total + direction[axis], 0));
                mission.step(seconds, sum(0), sum(1));
            }

            const blend = reducedMotion ? 1 : 1 - Math.exp(-CAMERA_RESPONSE * seconds);
            camera.lon += (mission.lon - camera.lon) * blend;
            camera.lat += (mission.lat - camera.lat) * blend;
            map.jumpTo(flightCamera());
            drawSatellite();
            drawHud(now);
            if (arrived) shoot();
        }
        requestAnimationFrame(frame);
    }

    // --- CONTROLS ---

    const canvas = map.getCanvasContainer();
    const steerWithPointer = (event: PointerEvent) => {
        const {left, top} = canvas.getBoundingClientRect();
        pointer = {x: event.clientX - left, y: event.clientY - top};
    };
    canvas.addEventListener('pointerdown', (event) => {
        if (mode !== 'flying' || !event.isPrimary || event.button !== 0) return;
        canvas.setPointerCapture(event.pointerId);
        setAutopilot(false);
        steerWithPointer(event);
    });
    canvas.addEventListener('pointermove', (event) => {
        if (pointer && event.isPrimary) steerWithPointer(event);
    });
    for (const type of ['pointerup', 'pointercancel'] as const) {
        canvas.addEventListener(type, (event) => {
            if (event.isPrimary) pointer = undefined;
        });
    }
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());

    addEventListener('keydown', (event) => {
        if (mode !== 'flying' || !root.classList.contains('playing') || event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.code in KEYS) {
            pressed.add(event.code);
            setAutopilot(false);
            event.preventDefault();
        } else if (event.code === 'Space' && !(event.target instanceof HTMLButtonElement)) {
            if (!event.repeat) shoot();
            event.preventDefault();
        }
    });
    addEventListener('keyup', (event) => pressed.delete(event.code));
    addEventListener('blur', releaseControls);

    element('shoot').addEventListener('click', shoot);
    autopilotButton.addEventListener('click', () => setAutopilot(!autopilot));
    element('previous').addEventListener('click', () => turnPage(-1));
    element('next').addEventListener('click', () => turnPage(1));
    element('close').addEventListener('click', closeStories);
    element('again').addEventListener('click', restart);
    element('share').addEventListener('click', share);
    all('[data-album]').forEach((button) =>
        button.addEventListener('click', () => {
            if (mode === 'flying' || mode === 'finale') openStories([Number(button.dataset.album)], false);
        }),
    );

    drawProgress();
    setMode('intro');
    const start = element<HTMLButtonElement>('start');
    start.disabled = false;
    start.addEventListener('click', () => {
        // a focused button would swallow the space bar
        start.blur();
        if (narrow.matches) {
            // the attribution would cover the controls; it stays available behind its button
            const attribution = document.querySelector('.maplibregl-ctrl-attrib');
            attribution?.classList.remove('maplibregl-compact-show');
            attribution?.removeAttribute('open');
        }
        takeOff(4000);
        requestAnimationFrame(frame);
    });
}

function pairs(flat: Float64Array): [number, number][] {
    return Array.from({length: flat.length / 2}, (_, i) => [flat[2 * i], flat[2 * i + 1]]);
}

/** Avoids needless announcements by screen readers. */
function setText(target: Element, value: string) {
    if (target.textContent !== value) target.textContent = value;
}
