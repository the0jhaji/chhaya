"use client";

import "cesium/Build/Cesium/Widgets/widgets.css";
import { useEffect, useRef, useState } from "react";
import type { ChhayaPositions, RouteSamplePoint, RouteWaypoint } from "@/lib/types";

type DemoSite = { id: string; name: string; lat: number; lon: number; note: string };
type Risk = "HIGH" | "MEDIUM" | "LOW" | "EMISSION" | "QUIET";
type Props = {
  site: DemoSite;
  positions: ChhayaPositions | null;
  selectedTimeMs: number;
  risk: Risk;
  selectedSatellite: string;
  onSelectSatellite: (name: string) => void;
  onPickLocation?: (lat: number, lon: number) => void;
  routeMode?: boolean;
  routeWaypoints?: RouteWaypoint[] | null;
  routePoints?: RouteSamplePoint[] | null;
  routeActiveTimeMs?: number | null;
  onAddWaypoint?: (lat: number, lon: number) => void;
  upcomingSatellites?: string[];
  whatIfScenario?: {
    satellite: string;
    delta_a_km: number;
    reach_km: number;
    track?: [string, number, number, number][];
  } | null;
};

type CesiumNamespace = typeof import("cesium");

const sensorColor: Record<string, string> = {
  OPTICAL: "#e8ad4a",
  SAR: "#79b8cc",
  RF: "#b49bd2",
};

const riskColorMap: Record<Risk, string> = {
  HIGH: "#d36b4f",
  MEDIUM: "#e8ad4a",
  EMISSION: "#b49bd2",
  LOW: "#79b8cc",
  QUIET: "#70b58b",
};

function siteColor(Cesium: CesiumNamespace, risk: Risk) {
  const color = risk === "HIGH" ? "#d36b4f" : risk === "MEDIUM" || risk === "EMISSION" ? "#e8ad4a" : "#70b58b";
  return Cesium.Color.fromCssColorString(color);
}

function getVehiclePosition(points: RouteSamplePoint[], timeMs: number): { lat: number; lon: number } | null {
  if (!points || points.length === 0) return null;
  if (points.length === 1) return { lat: points[0].lat, lon: points[0].lon };
  const tStart = new Date(points[0].eta_utc).getTime();
  const tEnd = new Date(points[points.length - 1].eta_utc).getTime();
  if (timeMs <= tStart) return { lat: points[0].lat, lon: points[0].lon };
  if (timeMs >= tEnd) return { lat: points[points.length - 1].lat, lon: points[points.length - 1].lon };

  for (let i = 0; i < points.length - 1; i++) {
    const t0 = new Date(points[i].eta_utc).getTime();
    const t1 = new Date(points[i + 1].eta_utc).getTime();
    if (timeMs >= t0 && timeMs <= t1) {
      const span = t1 - t0;
      const frac = span > 0 ? (timeMs - t0) / span : 0;
      return {
        lat: points[i].lat + frac * (points[i + 1].lat - points[i].lat),
        lon: points[i].lon + frac * (points[i + 1].lon - points[i].lon),
      };
    }
  }
  return { lat: points[points.length - 1].lat, lon: points[points.length - 1].lon };
}

export default function ExposureGlobe({
  site,
  positions,
  selectedTimeMs,
  risk,
  selectedSatellite,
  onSelectSatellite,
  onPickLocation,
  routeMode,
  routeWaypoints,
  routePoints,
  routeActiveTimeMs,
  onAddWaypoint,
  upcomingSatellites,
  whatIfScenario,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<import("cesium").Viewer | null>(null);
  const cesiumRef = useRef<CesiumNamespace | null>(null);
  const callbacksRef = useRef({ onSelectSatellite, onPickLocation, onAddWaypoint, routeMode });
  const propsRef = useRef({ risk, selectedTimeMs, routeActiveTimeMs });
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    callbacksRef.current = { onSelectSatellite, onPickLocation, onAddWaypoint, routeMode };
  }, [onSelectSatellite, onPickLocation, onAddWaypoint, routeMode]);

  useEffect(() => {
    propsRef.current = { risk, selectedTimeMs, routeActiveTimeMs };
  }, [risk, selectedTimeMs, routeActiveTimeMs]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const globeContainer = container;
    let cancelled = false;
    let handler: import("cesium").ScreenSpaceEventHandler | null = null;
    let tickListener: (() => void) | null = null;
    let resizeObserver: ResizeObserver | null = null;

    async function mount() {
      try {
        (window as Window & { CESIUM_BASE_URL?: string }).CESIUM_BASE_URL = "/cesium/";
        const Cesium = await import("cesium");
        if (cancelled) return;
        const imagery = await Cesium.TileMapServiceImageryProvider.fromUrl(
          Cesium.buildModuleUrl("Assets/Textures/NaturalEarthII"),
        );
        if (cancelled) return;
        const viewer = new Cesium.Viewer(globeContainer, {
          baseLayer: new Cesium.ImageryLayer(imagery),
          animation: false,
          timeline: false,
          baseLayerPicker: false,
          geocoder: false,
          homeButton: false,
          sceneModePicker: false,
          navigationHelpButton: false,
          fullscreenButton: false,
          infoBox: false,
          selectionIndicator: false,
          skyBox: false,
          requestRenderMode: true,
          maximumRenderTimeChange: 0.5,
        });

        viewer.resolutionScale = Math.min(window.devicePixelRatio || 1, 1.5);
        viewer.scene.backgroundColor = Cesium.Color.fromCssColorString("#080b10");
        viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#101820");
        viewer.scene.globe.enableLighting = false;

        // Real-time clock setup (multiplier 1, starts at current time)
        viewer.clock.clockStep = Cesium.ClockStep.SYSTEM_CLOCK_MULTIPLIER;
        viewer.clock.multiplier = 1.0;
        viewer.clock.shouldAnimate = true;
        viewer.clock.currentTime = Cesium.JulianDate.fromDate(new Date());

        tickListener = () => {
          viewer.scene.requestRender();
        };
        viewer.clock.onTick.addEventListener(tickListener);

        const layer = viewer.imageryLayers.get(0);
        layer.brightness = 0.42;
        layer.contrast = 1.12;
        layer.saturation = 0.18;

        const pick = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
        pick.setInputAction((click: { position: import("cesium").Cartesian2 }) => {
          const target = viewer.scene.pick(click.position);
          const id = target?.id && typeof target.id.id === "string" ? target.id.id : "";
          if (id.startsWith("sat:")) {
            callbacksRef.current.onSelectSatellite(id.slice(4));
            return;
          }

          // Ray-cast to pick lat/lon on globe surface
          const ray = viewer.camera.getPickRay(click.position);
          if (ray) {
            const cartesian = viewer.scene.globe.pick(ray, viewer.scene) || viewer.scene.camera.pickEllipsoid(click.position, viewer.scene.globe.ellipsoid);
            if (cartesian) {
              const cartographic = Cesium.Cartographic.fromCartesian(cartesian);
              const lat = Cesium.Math.toDegrees(cartographic.latitude);
              const lon = Cesium.Math.toDegrees(cartographic.longitude);
              if (Number.isFinite(lat) && Number.isFinite(lon)) {
                if (callbacksRef.current.routeMode && callbacksRef.current.onAddWaypoint) {
                  callbacksRef.current.onAddWaypoint(Number(lat.toFixed(4)), Number(lon.toFixed(4)));
                } else {
                  callbacksRef.current.onPickLocation?.(Number(lat.toFixed(4)), Number(lon.toFixed(4)));
                }
              }
            }
          }
        }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

        handler = pick;
        if (typeof ResizeObserver !== "undefined") {
          resizeObserver = new ResizeObserver(() => {
            if (viewerRef.current && !viewerRef.current.isDestroyed()) {
              viewerRef.current.resize();
              viewerRef.current.scene.requestRender();
            }
          });
          resizeObserver.observe(globeContainer);
        }
        viewerRef.current = viewer;
        cesiumRef.current = Cesium;
        setStatus("ready");
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "The globe could not start.");
          setStatus("error");
        }
      }
    }

    void mount();

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      if (viewerRef.current && tickListener) {
        viewerRef.current.clock.onTick.removeEventListener(tickListener);
      }
      handler?.destroy();
      viewerRef.current?.destroy();
      viewerRef.current = null;
      cesiumRef.current = null;
    };
  }, []);

  // Update entities (site, satellites, route)
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || status !== "ready") return;
    viewer.entities.removeAll();

    // 1. Site Marker (when not exclusively viewing a route)
    if (!routeMode) {
      const marker = siteColor(Cesium, propsRef.current.risk);
      viewer.entities.add({
        id: "demo-site",
        name: `${site.name} · Site Reference`,
        position: Cesium.Cartesian3.fromDegrees(site.lon, site.lat, 0),
        point: { pixelSize: 13, color: marker, outlineColor: Cesium.Color.WHITE, outlineWidth: 2, disableDepthTestDistance: 0 },
        label: {
          text: site.name,
          font: "bold 13px Segoe UI, sans-serif",
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -24),
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 35_000_000),
          disableDepthTestDistance: 0,
        },
      });
    }

    // 2. Satellite Orbits and Positions
    const candidatePositions: import("cesium").Cartesian3[] = routeMode
      ? []
      : [Cesium.Cartesian3.fromDegrees(site.lon, site.lat, 0)];

    for (const sat of positions?.satellites ?? []) {
      if (sat.track.length < 2) continue;
      const property = new Cesium.SampledPositionProperty();
      const trackPositions: import("cesium").Cartesian3[] = [];
      for (const [iso, lat, lon, altitude] of sat.track) {
        const date = new Date(iso);
        if (!Number.isFinite(date.getTime())) continue;
        const time = Cesium.JulianDate.fromDate(date);
        const point = Cesium.Cartesian3.fromDegrees(lon, lat, altitude);
        property.addSample(time, point);
        trackPositions.push(point);
      }
      if (trackPositions.length < 2) continue;
      property.setInterpolationOptions({
        interpolationDegree: 1,
        interpolationAlgorithm: Cesium.LinearApproximation,
      });
      const validTrack = sat.track.filter(([iso]) => Number.isFinite(new Date(iso).getTime()));
      if (validTrack.length < 2) continue;
      const available = new Cesium.TimeInterval({
        start: Cesium.JulianDate.fromDate(new Date(validTrack[0][0])),
        stop: Cesium.JulianDate.fromDate(new Date(validTrack[validTrack.length - 1][0])),
      });
      const color = Cesium.Color.fromCssColorString(sensorColor[sat.sensor] ?? "#8b9aaa");
      const isWhatIfTarget = Boolean(whatIfScenario && whatIfScenario.satellite === sat.satellite);
      const isProminent =
        sat.satellite === selectedSatellite ||
        (upcomingSatellites && upcomingSatellites.includes(sat.satellite));
      
      // If What-If is active on this satellite: draw baseline orbit faintly
      const alpha = isWhatIfTarget ? 0.22 : (isProminent ? 0.75 : 0.12);
      const polyWidth = isWhatIfTarget ? 1.0 : (isProminent ? 1.6 : 0.6);
      const ptSize = isWhatIfTarget ? 5 : (isProminent ? 8 : 4);

      viewer.entities.add({
        id: `sat:${sat.satellite}`,
        name: isWhatIfTarget ? `${sat.satellite} (Baseline)` : sat.satellite,
        availability: new Cesium.TimeIntervalCollection([available]),
        position: property,
        point: { pixelSize: ptSize, color: color.withAlpha(isWhatIfTarget ? 0.4 : (isProminent ? 1.0 : 0.3)), outlineColor: Cesium.Color.BLACK, outlineWidth: 1 },
        label: {
          text: sat.satellite,
          show: false,
          font: "12px Segoe UI, sans-serif",
          fillColor: color,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -18),
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 30_000_000),
        },
        polyline: {
          positions: trackPositions,
          width: polyWidth,
          material: color.withAlpha(alpha),
        },
      });

      // Draw scenario orbit solid in the same colour family
      if (isWhatIfTarget && whatIfScenario?.track && whatIfScenario.track.length >= 2) {
        const scenProperty = new Cesium.SampledPositionProperty();
        const scenTrackPositions: import("cesium").Cartesian3[] = [];
        for (const [iso, sLat, sLon, sAlt] of whatIfScenario.track) {
          const d = new Date(iso);
          if (!Number.isFinite(d.getTime())) continue;
          const t = Cesium.JulianDate.fromDate(d);
          const pt = Cesium.Cartesian3.fromDegrees(sLon, sLat, sAlt);
          scenProperty.addSample(t, pt);
          scenTrackPositions.push(pt);
        }
        if (scenTrackPositions.length >= 2) {
          const scenAvailable = new Cesium.TimeInterval({
            start: Cesium.JulianDate.fromDate(new Date(whatIfScenario.track[0][0])),
            stop: Cesium.JulianDate.fromDate(new Date(whatIfScenario.track[whatIfScenario.track.length - 1][0])),
          });
          viewer.entities.add({
            id: `sat:scenario:${sat.satellite}`,
            name: `${sat.satellite} (Hypothetical Scenario)`,
            availability: new Cesium.TimeIntervalCollection([scenAvailable]),
            position: scenProperty,
            point: { pixelSize: 9, color: color.withAlpha(1.0), outlineColor: Cesium.Color.WHITE, outlineWidth: 1.5 },
            label: {
              text: `${sat.satellite} [What-If]`,
              show: true,
              font: "bold 12px Segoe UI, sans-serif",
              fillColor: color,
              outlineColor: Cesium.Color.BLACK,
              outlineWidth: 3,
              style: Cesium.LabelStyle.FILL_AND_OUTLINE,
              pixelOffset: new Cesium.Cartesian2(0, -20),
              distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 30_000_000),
            },
            polyline: {
              positions: scenTrackPositions,
              width: 2.8,
              material: color.withAlpha(0.95), // Solid scenario orbit in same colour family
            },
          });
        }
      }
    }

    // 3. Route Rendering (when routeMode is true or routeWaypoints / routePoints provided)
    const routeCartesians: import("cesium").Cartesian3[] = [];
    if (routeMode && routePoints && routePoints.length >= 2) {
      // Draw colored segments between consecutive sample points
      for (let i = 0; i < routePoints.length - 1; i++) {
        const p1 = routePoints[i];
        const p2 = routePoints[i + 1];
        const pos1 = Cesium.Cartesian3.fromDegrees(p1.lon, p1.lat, 10);
        const pos2 = Cesium.Cartesian3.fromDegrees(p2.lon, p2.lat, 10);
        routeCartesians.push(pos1, pos2);

        // Segment risk is the worst risk between the two endpoints
        const segRisk = p1.exposure >= p2.exposure ? p1.risk : p2.risk;
        const segColor = Cesium.Color.fromCssColorString(riskColorMap[segRisk] ?? "#70b58b");

        viewer.entities.add({
          id: `route-seg-${i}`,
          name: `Route segment ${i + 1}: ${p1.cum_dist_km} - ${p2.cum_dist_km} km (${segRisk})`,
          polyline: {
            positions: [pos1, pos2],
            width: 4.5,
            material: segColor,
          },
        });
      }

      // Draw sample points along the route
      routePoints.forEach((pt) => {
        viewer.entities.add({
          id: `route-pt-${pt.index}`,
          position: Cesium.Cartesian3.fromDegrees(pt.lon, pt.lat, 15),
          point: {
            pixelSize: 6,
            color: Cesium.Color.fromCssColorString(riskColorMap[pt.risk] ?? "#70b58b"),
            outlineColor: Cesium.Color.WHITE,
            outlineWidth: 1,
            disableDepthTestDistance: 0,
          },
        });
      });

      // Start and End terminal markers
      const startPt = routePoints[0];
      const endPt = routePoints[routePoints.length - 1];

      viewer.entities.add({
        id: "route-start",
        name: "Route Start",
        position: Cesium.Cartesian3.fromDegrees(startPt.lon, startPt.lat, 20),
        point: { pixelSize: 12, color: Cesium.Color.fromCssColorString("#70b58b"), outlineColor: Cesium.Color.WHITE, outlineWidth: 2, disableDepthTestDistance: 0 },
        label: {
          text: "Start",
          font: "bold 12px Segoe UI, sans-serif",
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 2,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -20),
          disableDepthTestDistance: 0,
        },
      });

      viewer.entities.add({
        id: "route-dest",
        name: "Route Destination",
        position: Cesium.Cartesian3.fromDegrees(endPt.lon, endPt.lat, 20),
        point: { pixelSize: 12, color: Cesium.Color.fromCssColorString("#d36b4f"), outlineColor: Cesium.Color.WHITE, outlineWidth: 2, disableDepthTestDistance: 0 },
        label: {
          text: "Destination",
          font: "bold 12px Segoe UI, sans-serif",
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 2,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -20),
          disableDepthTestDistance: 0,
        },
      });

      // Camera view on the route
      if (routeCartesians.length > 0) {
        const sphere = Cesium.BoundingSphere.fromPoints(routeCartesians);
        viewer.camera.flyToBoundingSphere(sphere, {
          duration: 0.8,
          offset: new Cesium.HeadingPitchRange(0, -Math.PI / 2.7, Math.max(sphere.radius * 3.0, 350_000)),
        });
      }
    } else if (routeMode && routeWaypoints && routeWaypoints.length >= 2) {
      // Waypoint outline before calculation completes
      const wpCartesians = routeWaypoints.map((wp) => Cesium.Cartesian3.fromDegrees(wp.lon, wp.lat, 10));
      viewer.entities.add({
        id: "route-waypoint-line",
        polyline: {
          positions: wpCartesians,
          width: 3.0,
          material: Cesium.Color.fromCssColorString("#798b9c").withAlpha(0.7),
        },
      });
      routeWaypoints.forEach((wp, idx) => {
        viewer.entities.add({
          id: `route-wp-${idx}`,
          position: Cesium.Cartesian3.fromDegrees(wp.lon, wp.lat, 15),
          point: { pixelSize: 8, color: Cesium.Color.CYAN, outlineColor: Cesium.Color.BLACK, outlineWidth: 1 },
          label: {
            text: wp.name ?? `WP ${idx + 1}`,
            font: "11px Segoe UI, sans-serif",
            fillColor: Cesium.Color.WHITE,
            pixelOffset: new Cesium.Cartesian2(0, -16),
          },
        });
      });
      const sphere = Cesium.BoundingSphere.fromPoints(wpCartesians);
      viewer.camera.flyToBoundingSphere(sphere, {
        duration: 0.8,
        offset: new Cesium.HeadingPitchRange(0, -Math.PI / 2.7, Math.max(sphere.radius * 3.0, 350_000)),
      });
    } else {
      // Default Camera centering on single site
      if (candidatePositions.length > 0) {
        const sphere = Cesium.BoundingSphere.fromPoints(candidatePositions);
        viewer.camera.flyToBoundingSphere(sphere, {
          duration: 0.7,
          offset: new Cesium.HeadingPitchRange(0, -Math.PI / 2.6, Math.max(sphere.radius * 3.5, 1_200_000)),
        });
      }
    }

    viewer.scene.requestRender();
  }, [site, positions, status, routeMode, routeWaypoints, routePoints, selectedSatellite, upcomingSatellites, whatIfScenario]);

  // Update site risk marker color (when in site mode)
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || status !== "ready" || routeMode) return;
    const entity = viewer.entities.getById("demo-site");
    if (entity?.point) entity.point.color = new Cesium.ConstantProperty(siteColor(Cesium, risk));
    viewer.scene.requestRender();
  }, [risk, status, routeMode]);

  // Update selected satellite highlight
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || status !== "ready") return;
    for (const entity of viewer.entities.values) {
      if (typeof entity.id === "string" && entity.id.startsWith("sat:") && entity.label) {
        entity.label.show = new (cesiumRef.current!.ConstantProperty)(entity.id === `sat:${selectedSatellite}`);
      }
    }
    viewer.scene.requestRender();
  }, [selectedSatellite, status]);

  // Update vehicle scrubber marker along route
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || status !== "ready") return;

    if (!routeMode || !routePoints || routePoints.length < 2 || !routeActiveTimeMs) {
      viewer.entities.removeById("route-vehicle");
      viewer.scene.requestRender();
      return;
    }

    const pos = getVehiclePosition(routePoints, routeActiveTimeMs);
    if (!pos) {
      viewer.entities.removeById("route-vehicle");
      viewer.scene.requestRender();
      return;
    }

    const vCart = Cesium.Cartesian3.fromDegrees(pos.lon, pos.lat, 25);
    const existing = viewer.entities.getById("route-vehicle");
    if (existing) {
      existing.position = new Cesium.ConstantPositionProperty(vCart);
    } else {
      viewer.entities.add({
        id: "route-vehicle",
        name: "Vehicle in Transit",
        position: vCart,
        point: {
          pixelSize: 14,
          color: Cesium.Color.fromCssColorString("#00e5ff"),
          outlineColor: Cesium.Color.WHITE,
          outlineWidth: 2,
          disableDepthTestDistance: 0,
        },
        label: {
          text: "Vehicle",
          font: "bold 11px Segoe UI, sans-serif",
          fillColor: Cesium.Color.fromCssColorString("#00e5ff"),
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 2,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -22),
          disableDepthTestDistance: 0,
        },
      });
    }

    viewer.scene.requestRender();
  }, [routeMode, routePoints, routeActiveTimeMs, status]);

  // Update current simulation time if user scrubbed on main timeline
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || status !== "ready" || routeMode) return;
    viewer.clock.currentTime = Cesium.JulianDate.fromDate(new Date(selectedTimeMs));
    viewer.scene.requestRender();
  }, [selectedTimeMs, status, routeMode]);

  return (
    <section className="orbit-globe" aria-label="Satellite orbit tracking and access window demonstration">
      <div className="orbit-globe-canvas" ref={containerRef} />
      {status === "loading" ? <div className="orbit-globe-state">Loading real-time 3D globe…</div> : null}
      {status === "error" ? <div className="orbit-globe-state orbit-globe-error" role="alert">Globe unavailable: {error}</div> : null}
      {positions?.satellites.length === 0 ? <div className="orbit-globe-hint">No orbit tracks available. Check backend connection.</div> : null}
      <div className="orbit-globe-legend" aria-label="Sensor colours">
        {routeMode ? (
          <>
            <span><i style={{ background: riskColorMap.HIGH }} />HIGH</span>
            <span><i style={{ background: riskColorMap.MEDIUM }} />MED</span>
            <span><i style={{ background: riskColorMap.LOW }} />LOW</span>
            <span><i style={{ background: riskColorMap.QUIET }} />QUIET</span>
            <span className="legend-hint">· Route planner active (segments coloured by exposure)</span>
          </>
        ) : (
          <>
            {Object.entries(sensorColor).map(([sensor, color]) => <span key={sensor}><i style={{ background: color }} />{sensor}</span>)}
            <span className="legend-hint">· Click anywhere on globe to analyze location</span>
          </>
        )}
      </div>
    </section>
  );
}
