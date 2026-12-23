//! Satellite game: a freely hovering satellite collects stations on the ground.

use std::f64::consts::TAU;
use wasm_bindgen::prelude::*;

const EARTH_RADIUS_KM: f64 = 6371.0;
const KM_PER_DEGREE: f64 = EARTH_RADIUS_KM * TAU / 360.0;

/// Crosses Germany from north to south in about five seconds.
const MAX_SPEED: f64 = 180.0;
/// How quickly the velocity follows the controls, in 1/s.
const RESPONSE: f64 = 4.0;
/// Speed per remaining distance when approaching a point, in 1/s.
const APPROACH: f64 = 2.5;
/// Speed per remaining distance to the edge of the area, in 1/s.
const EDGE_BRAKE: f64 = 3.0;

/// Stations within this radius are captured together.
const VIEW_RADIUS_KM: f64 = 25.0;
/// The autopilot counts as arrived within this distance.
const ARRIVAL_KM: f64 = 3.0;

/// Germany and Davos.
const LON_RANGE: (f64, f64) = (5.5, 15.5);
const LAT_RANGE: (f64, f64) = (46.2, 55.2);

const FOOTPRINT_POINTS: usize = 48;

struct Station {
    lon: f64,
    lat: f64,
    captured: bool,
}

/// All coordinates are in degrees, distances in km and times in seconds.
#[wasm_bindgen]
pub struct Mission {
    lon: f64,
    lat: f64,
    /// Velocity to the east and to the north.
    velocity: (f64, f64),
    stations: Vec<Station>,
}

#[wasm_bindgen]
impl Mission {
    /// `stations` is `[lon, lat, lon, lat, …]`.
    #[wasm_bindgen(constructor)]
    pub fn new(lon: f64, lat: f64, stations: &[f64]) -> Mission {
        Mission {
            lon,
            lat,
            velocity: (0.0, 0.0),
            stations: stations
                .as_chunks()
                .0
                .iter()
                .map(|&[lon, lat]| Station {
                    lon,
                    lat,
                    captured: false,
                })
                .collect(),
        }
    }

    /// Advances the game with thrust to the east (`x`) and to the north (`y`).
    /// Without thrust, the satellite glides to a halt.
    pub fn step(&mut self, seconds: f64, x: f64, y: f64) {
        let scale = MAX_SPEED / x.hypot(y).max(1.0);
        self.advance(seconds, (x * scale, y * scale));
    }

    /// Advances the game while flying to a point and braking there.
    pub fn step_towards(&mut self, seconds: f64, lon: f64, lat: f64) {
        let (x, y) = self.offset_km(lon, lat);
        let distance = x.hypot(y);
        let speed = (distance * APPROACH).min(MAX_SPEED);
        let scale = speed / distance.max(1e-9);
        self.advance(seconds, (x * scale, y * scale));
    }

    /// Flies to the nearest open station. Returns whether it has arrived.
    pub fn step_autopilot(&mut self, seconds: f64) -> bool {
        let Some((lon, lat)) = self.nearest_open().map(|s| (s.lon, s.lat)) else {
            self.step(seconds, 0.0, 0.0);
            return false;
        };
        self.step_towards(seconds, lon, lat);
        self.nearest_distance_km() < ARRIVAL_KM
    }

    /// Takes a photo and returns the indices of all newly captured stations.
    pub fn capture(&mut self) -> Vec<u32> {
        let mut captured = vec![];
        for i in 0..self.stations.len() {
            if self.is_in_view(&self.stations[i]) {
                self.stations[i].captured = true;
                captured.push(i as u32);
            }
        }
        captured
    }

    /// Forgets all captured stations.
    pub fn restart(&mut self) {
        for station in &mut self.stations {
            station.captured = false;
        }
        self.velocity = (0.0, 0.0);
    }

    pub fn stop(&mut self) {
        self.velocity = (0.0, 0.0);
    }

    #[wasm_bindgen(getter)]
    pub fn lon(&self) -> f64 {
        self.lon
    }

    #[wasm_bindgen(getter)]
    pub fn lat(&self) -> f64 {
        self.lat
    }

    /// Velocity to the east between -1 and 1.
    #[wasm_bindgen(getter)]
    pub fn drift(&self) -> f64 {
        self.velocity.0 / MAX_SPEED
    }

    #[wasm_bindgen(getter)]
    pub fn is_complete(&self) -> bool {
        self.stations.iter().all(|s| s.captured)
    }

    /// Number of open stations that a photo would capture now.
    #[wasm_bindgen(getter)]
    pub fn stations_in_view(&self) -> usize {
        self.stations.iter().filter(|s| self.is_in_view(s)).count()
    }

    /// Index of the nearest open station.
    #[wasm_bindgen(getter)]
    pub fn nearest(&self) -> Option<usize> {
        let nearest = self.nearest_open()?;
        self.stations.iter().position(|s| std::ptr::eq(s, nearest))
    }

    /// Infinite if there is no open station.
    #[wasm_bindgen(getter)]
    pub fn nearest_distance_km(&self) -> f64 {
        self.nearest_open()
            .map_or(f64::INFINITY, |s| self.distance_km(s))
    }

    /// Compass direction to the nearest open station in degrees.
    #[wasm_bindgen(getter)]
    pub fn nearest_direction(&self) -> f64 {
        self.nearest_open().map_or(0.0, |s| {
            let (x, y) = self.offset_km(s.lon, s.lat);
            x.atan2(y).to_degrees()
        })
    }

    /// Outline of the visible area as a closed ring `[lon, lat, lon, lat, …]`.
    pub fn footprint(&self) -> Vec<f64> {
        (0..=FOOTPRINT_POINTS)
            .flat_map(|i| {
                let angle = TAU * (i % FOOTPRINT_POINTS) as f64 / FOOTPRINT_POINTS as f64;
                let (lon, lat) =
                    self.moved_by(VIEW_RADIUS_KM * angle.sin(), VIEW_RADIUS_KM * angle.cos());
                [lon, lat]
            })
            .collect()
    }
}

impl Mission {
    fn advance(&mut self, seconds: f64, wanted: (f64, f64)) {
        let blend = 1.0 - (-RESPONSE * seconds).exp();
        self.velocity.0 += (wanted.0 - self.velocity.0) * blend;
        self.velocity.1 += (wanted.1 - self.velocity.1) * blend;

        // brake softly in front of the edges of the area
        let (west, south) = self.offset_km(LON_RANGE.0, LAT_RANGE.0);
        let (east, north) = self.offset_km(LON_RANGE.1, LAT_RANGE.1);
        let limit = |v: f64, low: f64, high: f64| {
            v.clamp((low * EDGE_BRAKE).min(0.0), (high * EDGE_BRAKE).max(0.0))
        };
        self.velocity.0 = limit(self.velocity.0, west, east);
        self.velocity.1 = limit(self.velocity.1, south, north);

        let (lon, lat) = self.moved_by(self.velocity.0 * seconds, self.velocity.1 * seconds);
        self.lon = lon.clamp(LON_RANGE.0, LON_RANGE.1);
        self.lat = lat.clamp(LAT_RANGE.0, LAT_RANGE.1);
    }

    /// The area is small enough to treat the surroundings of the satellite as flat.
    fn moved_by(&self, east_km: f64, north_km: f64) -> (f64, f64) {
        (
            self.lon + east_km / (KM_PER_DEGREE * self.lat.to_radians().cos()),
            self.lat + north_km / KM_PER_DEGREE,
        )
    }

    fn offset_km(&self, lon: f64, lat: f64) -> (f64, f64) {
        (
            (lon - self.lon) * KM_PER_DEGREE * self.lat.to_radians().cos(),
            (lat - self.lat) * KM_PER_DEGREE,
        )
    }

    fn distance_km(&self, station: &Station) -> f64 {
        let (x, y) = self.offset_km(station.lon, station.lat);
        x.hypot(y)
    }

    fn is_in_view(&self, station: &Station) -> bool {
        !station.captured && self.distance_km(station) <= VIEW_RADIUS_KM
    }

    fn nearest_open(&self) -> Option<&Station> {
        self.stations
            .iter()
            .filter(|s| !s.captured)
            .min_by(|a, b| self.distance_km(a).total_cmp(&self.distance_km(b)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FRAME: f64 = 1.0 / 60.0;
    const GIESSEN: [f64; 2] = [8.6935, 50.5665];
    const MARBURG: [f64; 2] = [8.7702, 50.809];
    const SCHOOL: [f64; 2] = [8.767, 50.797];
    const LEONINUM: [f64; 2] = [7.0925, 50.7345];
    const BONN: [f64; 2] = [7.12, 50.72];
    const BIRLINGHOVEN: [f64; 2] = [7.2046, 50.7497];
    const DAVOS: [f64; 2] = [9.8355, 46.8027];
    const GOETTINGEN: [f64; 2] = [9.9368, 51.542];

    fn stations() -> Vec<f64> {
        [
            GIESSEN,
            MARBURG,
            SCHOOL,
            LEONINUM,
            BONN,
            BIRLINGHOVEN,
            DAVOS,
            GOETTINGEN,
        ]
        .concat()
    }

    fn at([lon, lat]: [f64; 2]) -> Mission {
        Mission::new(lon, lat, &stations())
    }

    #[test]
    fn flies_in_every_direction() {
        for (x, y) in [(1.0, 0.0), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0), (1.0, 1.0)] {
            let mut mission = at(GOETTINGEN);
            for _ in 0..60 {
                mission.step(FRAME, x, y);
            }
            assert_eq!((mission.lon - GOETTINGEN[0]).signum() * x.abs(), x);
            assert_eq!((mission.lat - GOETTINGEN[1]).signum() * y.abs(), y);
            let speed = mission.velocity.0.hypot(mission.velocity.1);
            assert!(speed <= MAX_SPEED + 1e-6, "diagonals must not be faster");
        }
    }

    #[test]
    fn halts_without_thrust() {
        let mut mission = at(GOETTINGEN);
        for _ in 0..60 {
            mission.step(FRAME, 1.0, 0.0);
        }
        let released = mission.lon;
        for _ in 0..120 {
            mission.step(FRAME, 0.0, 0.0);
        }
        assert!(mission.velocity.0.abs() < 1.0);
        let glided_km = (mission.lon - released) * KM_PER_DEGREE * mission.lat.to_radians().cos();
        assert!((20.0..60.0).contains(&glided_km), "{glided_km}");
    }

    #[test]
    fn stays_inside_the_area() {
        for (x, y) in [(1.0, 1.0), (-1.0, -1.0), (1.0, -1.0), (-1.0, 1.0)] {
            let mut mission = at(GOETTINGEN);
            for _ in 0..1200 {
                mission.step(FRAME, x, y);
                assert!((LON_RANGE.0..=LON_RANGE.1).contains(&mission.lon));
                assert!((LAT_RANGE.0..=LAT_RANGE.1).contains(&mission.lat));
            }
            // and it can leave the corner again
            let (lon, lat) = (mission.lon, mission.lat);
            for _ in 0..60 {
                mission.step(FRAME, -x, -y);
            }
            assert!((mission.lon - lon).abs() > 0.5 && (mission.lat - lat).abs() > 0.5);
        }
    }

    #[test]
    fn close_stations_are_captured_together() {
        assert_eq!(at(BONN).capture(), [3, 4, 5]);
        assert_eq!(at(MARBURG).capture(), [1, 2]);
        assert_eq!(at(GIESSEN).capture(), [0]);
        assert!(at([12.0, 53.0]).capture().is_empty());
    }

    #[test]
    fn stations_are_captured_only_once() {
        let mut mission = at(BONN);
        assert_eq!(mission.stations_in_view(), 3);
        mission.capture();
        assert_eq!(mission.stations_in_view(), 0);
        assert!(mission.capture().is_empty());
        mission.restart();
        assert_eq!(mission.stations_in_view(), 3);
    }

    #[test]
    fn autopilot_collects_everything_from_anywhere() {
        for lon in 6..=15 {
            for lat in 47..=55 {
                let mut mission = at([f64::from(lon), f64::from(lat)]);
                let mut frames = 0;
                while !mission.is_complete() {
                    if mission.step_autopilot(FRAME) {
                        assert!(!mission.capture().is_empty());
                    }
                    frames += 1;
                    assert!(frames < 60 * 60, "stuck from {lon}/{lat}");
                }
                assert_eq!(mission.nearest(), None);
            }
        }
    }

    #[test]
    fn direction_is_a_compass_bearing() {
        let mission = Mission::new(10.0, 50.0, &[11.0, 50.0]);
        assert!((mission.nearest_direction() - 90.0).abs() < 1e-9);
        assert_eq!(mission.nearest(), Some(0));
    }
}
