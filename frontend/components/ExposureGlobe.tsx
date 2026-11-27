"use client";

import "cesium/Build/Cesium/Widgets/widgets.css";
import { useEffect, useRef, useState } from "react";
import type { ChhayaPositions } from "@/lib/types";

type DemoSite = { id: string; name: string; lat: number; lon: number; note: string };
type Risk = "HIGH" | "MEDIUM" | "LOW" | "EMISSION" | "QUIET";
type Props = {
  site: DemoSite;
  positions: ChhayaPositions | null;
  selectedTimeMs: number;
  risk: Risk;
  selectedSatellite: string;
  onSelectSatellite: (name: string) => void;
};

type CesiumNamespace = typeof import("cesium");

const sensorColor: Record<string, string> = {
  OPTICAL: "#e8ad4a",
  SAR: "#79b8cc",
  RF: "#b49bd2",
};

function siteColor(Cesium: CesiumNamespace, risk: Risk) {
  const color = risk === "HIGH" ? "#d36b4f" : risk === "MEDIUM" || risk === "EMISSION" ? "#e8ad4a" : "#70b58b";
  return Cesium.Color.fromCssColorString(color);
}

export default function ExposureGlobe({ site, positions, selectedTimeMs, risk, selectedSatellite, onSelectSatellite }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<import("cesium").Viewer | null>(null);
  const cesiumRef = useRef<CesiumNamespace | null>(null);
  const callbacksRef = useRef({ onSelectSatellite });
  const propsRef = useRef({ risk, selectedTimeMs });
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");

  useEffect(() => { callbacksRef.current = { onSelectSatellite }; }, [onSelectSatellite]);
  useEffect(() => { propsRef.current = { risk, selectedTimeMs }; }, [risk, selectedTimeMs]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const globeContainer = container;
    let cancelled = false;
    let handler: import("cesium").ScreenSpaceEventHandler | null = null;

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
          maximumRenderTimeChange: Number.POSITIVE_INFINITY,
        });
        viewer.resolutionScale = Math.min(window.devicePixelRatio || 1, 1.5);
        viewer.scene.backgroundColor = Cesium.Color.fromCssColorString("#080b10");
        viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#101820");
        viewer.scene.globe.enableLighting = false;
        const layer = viewer.imageryLayers.get(0);
        layer.brightness = 0.4;
        layer.contrast = 1.12;
        layer.saturation = 0.18;

        const pick = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
        pick.setInputAction((click: { position: import("cesium").Cartesian2 }) => {
          const target = viewer.scene.pick(click.position);
          const id = target?.id && typeof target.id.id === "string" ? target.id.id : "";
          if (id.startsWith("sat:")) callbacksRef.current.onSelectSatellite(id.slice(4));
        }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
        handler = pick;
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
      handler?.destroy();
      viewerRef.current?.destroy();
      viewerRef.current = null;
      cesiumRef.current = null;
    };
  }, []);

  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || status !== "ready") return;
    viewer.entities.removeAll();

    const marker = siteColor(Cesium, propsRef.current.risk);
    viewer.entities.add({
      id: "demo-site",
      name: `${site.name} · DEMO SITE`,
      position: Cesium.Cartesian3.fromDegrees(site.lon, site.lat, 0),
      point: { pixelSize: 13, color: marker, outlineColor: Cesium.Color.WHITE, outlineWidth: 2, disableDepthTestDistance: 0 },
      label: {
        text: `${site.name} · DEMO`,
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

    const candidatePositions: import("cesium").Cartesian3[] = [Cesium.Cartesian3.fromDegrees(site.lon, site.lat, 0)];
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
      viewer.entities.add({
        id: `sat:${sat.satellite}`,
        name: sat.satellite,
        availability: new Cesium.TimeIntervalCollection([available]),
        position: property,
        point: { pixelSize: 8, color, outlineColor: Cesium.Color.BLACK, outlineWidth: 1 },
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
          width: 1,
          material: color.withAlpha(0.52),
        },
      });
      if (sat.track.length) {
        const nearest = [...sat.track].sort((a, b) => {
          const da = Math.hypot(a[1] - site.lat, (a[2] - site.lon) * Math.cos(site.lat * Math.PI / 180));
          const db = Math.hypot(b[1] - site.lat, (b[2] - site.lon) * Math.cos(site.lat * Math.PI / 180));
          return da - db;
        })[0];
        candidatePositions.push(Cesium.Cartesian3.fromDegrees(nearest[2], nearest[1], nearest[3]));
      }
    }

    const now = Cesium.JulianDate.fromDate(new Date(propsRef.current.selectedTimeMs));
    viewer.clock.currentTime = now;
    viewer.clock.shouldAnimate = false;
    const nearby = candidatePositions
      .slice(1)
      .sort((a, b) => Cesium.Cartesian3.distance(candidatePositions[0], a) - Cesium.Cartesian3.distance(candidatePositions[0], b))[0];
    const cameraPoints = nearby && Cesium.Cartesian3.distance(candidatePositions[0], nearby) < 5_000_000
      ? [candidatePositions[0], nearby]
      : [candidatePositions[0]];
    const sphere = Cesium.BoundingSphere.fromPoints(cameraPoints);
    viewer.camera.flyToBoundingSphere(sphere, {
      duration: 0.7,
      offset: new Cesium.HeadingPitchRange(0, -Math.PI / 2.6, Math.max(sphere.radius * 3.5, 1_200_000)),
    });
    viewer.scene.requestRender();
  // The scene rebuild intentionally tracks only site/orbit identity; clock and marker
  // updates below use refs so scrubbing never reconstructs tracks or reframes the camera.
  }, [site, positions, status]);

  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || status !== "ready") return;
    const entity = viewer.entities.getById("demo-site");
    if (entity?.point) entity.point.color = new Cesium.ConstantProperty(siteColor(Cesium, risk));
    viewer.scene.requestRender();
  }, [risk, status]);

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

  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || status !== "ready") return;
    viewer.clock.currentTime = Cesium.JulianDate.fromDate(new Date(selectedTimeMs));
    viewer.scene.requestRender();
  }, [selectedTimeMs, status]);

  return (
    <section className="orbit-globe" aria-label="Public satellite orbit demonstration">
      <div className="orbit-globe-canvas" ref={containerRef} />
      {status === "loading" ? <div className="orbit-globe-state">Loading globe…</div> : null}
      {status === "error" ? <div className="orbit-globe-state orbit-globe-error" role="alert">Globe unavailable: {error}</div> : null}
      {positions?.satellites.length === 0 ? <div className="orbit-globe-hint">No orbit tracks are available. Check the backend connection or use synthetic mode.</div> : null}
      <div className="orbit-globe-legend" aria-label="Sensor colours">
        {Object.entries(sensorColor).map(([sensor, color]) => <span key={sensor}><i style={{ background: color }} />{sensor}</span>)}
      </div>
    </section>
  );
}
