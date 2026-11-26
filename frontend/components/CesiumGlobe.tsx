"use client";

import "cesium/Build/Cesium/Widgets/widgets.css";
import { useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    CESIUM_BASE_URL?: string;
  }
}
import { colorForEntity, markerImage, shapeForEntity } from "@/lib/entityVisual";
import { eventLocation } from "@/lib/playback";
import type { EntityState, Scenario, SimulationEvent, StateSnapshot } from "@/lib/types";

type Props = {
  scenario: Scenario | null;
  snapshots: StateSnapshot[];
  frame: EntityState[];
  events: SimulationEvent[];
  activeTimeS: number;
  selectedEntityId: string | null;
  selectedEventIndex: number | null;
  onSelectEntity: (entityId: string | null) => void;
  onSelectEvent: (index: number) => void;
};

type CesiumNamespace = typeof import("cesium");

export default function CesiumGlobe({
  scenario,
  snapshots,
  frame,
  events,
  activeTimeS,
  selectedEntityId,
  selectedEventIndex,
  onSelectEntity,
  onSelectEvent,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<import("cesium").Viewer | null>(null);
  const cesiumRef = useRef<CesiumNamespace | null>(null);
  const callbacksRef = useRef({ onSelectEntity, onSelectEvent });
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const framedScenario = useRef<string | null>(null);

  useEffect(() => {
    callbacksRef.current = { onSelectEntity, onSelectEvent };
  }, [onSelectEntity, onSelectEvent]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let handler: { destroy: () => void } | null = null;

    async function mount() {
      try {
        window.CESIUM_BASE_URL = "/cesium/";
        const Cesium = await import("cesium");
        if (cancelled || !container) return;

        const imagery = await Cesium.TileMapServiceImageryProvider.fromUrl(
          Cesium.buildModuleUrl("Assets/Textures/NaturalEarthII"),
        );
        if (cancelled) return;

        const viewer = new Cesium.Viewer(container, {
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
          shouldAnimate: false,
          requestRenderMode: true,
          maximumRenderTimeChange: Number.POSITIVE_INFINITY,
        });
        viewer.resolutionScale = Math.min(window.devicePixelRatio || 1, 1.5);

        viewer.scene.backgroundColor = Cesium.Color.fromCssColorString("#080b10");
        viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString("#101820");
        viewer.scene.globe.enableLighting = false;
        const atmosphere = viewer.scene.skyAtmosphere;
        if (atmosphere) {
          atmosphere.hueShift = -0.08;
          atmosphere.saturationShift = -0.35;
          atmosphere.brightnessShift = -0.45;
        }
        viewer.scene.screenSpaceCameraController.enableCollisionDetection = true;
        const layer = viewer.imageryLayers.get(0);
        layer.brightness = 0.34;
        layer.contrast = 1.2;
        layer.saturation = 0.12;
        layer.gamma = 0.9;
        viewer.camera.setView({
          destination: Cesium.Cartesian3.fromDegrees(18, 12, 18_000_000),
        });

        const pickHandler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
        pickHandler.setInputAction((click: { position: import("cesium").Cartesian2 }) => {
          const picked = viewer.scene.pick(click.position);
          const id = picked && picked.id && typeof picked.id.id === "string" ? picked.id.id : "";
          if (id.startsWith("entity:")) callbacksRef.current.onSelectEntity(id.slice(7));
          else if (id.startsWith("event:")) callbacksRef.current.onSelectEvent(Number(id.slice(6)));
          else callbacksRef.current.onSelectEntity(null);
        }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
        handler = pickHandler;

        viewerRef.current = viewer;
        cesiumRef.current = Cesium;
        setStatus("ready");
      } catch (cause) {
        if (!cancelled) {
          setStatus("error");
          setError(cause instanceof Error ? cause.message : "Globe failed to start.");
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

    const previous = viewer.entities.values
      .map((entity) => entity.id)
      .filter((id): id is string => typeof id === "string" && (id.startsWith("entity:") || id === "environment"));
    for (const id of previous) viewer.entities.removeById(id);

    if (scenario) {
      const env = scenario.environment;
      const ring = [
        env.min_lon, env.min_lat,
        env.max_lon, env.min_lat,
        env.max_lon, env.max_lat,
        env.min_lon, env.max_lat,
        env.min_lon, env.min_lat,
      ];
      viewer.entities.add({
        id: "environment",
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArray(ring),
          width: 1.5,
          material: Cesium.Color.fromCssColorString("#d6a34a").withAlpha(0.85),
          clampToGround: true,
        },
      });
      if (framedScenario.current !== scenario.id) {
        framedScenario.current = scenario.id;
        const latPad = Math.max((env.max_lat - env.min_lat) * 2.2, 1.2);
        const lonPad = Math.max((env.max_lon - env.min_lon) * 2.2, 1.2);
        viewer.camera.flyTo({
          destination: Cesium.Rectangle.fromDegrees(
            env.min_lon - lonPad,
            env.min_lat - latPad,
            env.max_lon + lonPad,
            env.max_lat + latPad,
          ),
          duration: 1.2,
        });
      }
    }

    for (const entity of frame) {
      const selected = entity.id === selectedEntityId;
      const color = colorForEntity(entity.entity_type, entity.status);
      const image = markerImage(shapeForEntity(entity.entity_type), color);
      viewer.entities.add({
        id: `entity:${entity.id}`,
        name: entity.name,
        position: Cesium.Cartesian3.fromDegrees(entity.position.lon, entity.position.lat, entity.position.altitude_m),
        billboard: {
          image,
          scale: selected ? 0.72 : 0.5,
          disableDepthTestDistance: 0,
          verticalOrigin: Cesium.VerticalOrigin.CENTER,
        },
        label: {
          text: entity.name,
          show: selected,
          font: "13px Segoe UI, sans-serif",
          fillColor: Cesium.Color.fromCssColorString(selected ? "#f3d7a1" : "#e7edf3"),
          outlineColor: Cesium.Color.fromCssColorString("#080b10"),
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -24),
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 30_000_000),
          disableDepthTestDistance: 0,
        },
        polyline:
          entity.position.altitude_m > 20
            ? {
                positions: Cesium.Cartesian3.fromDegreesArrayHeights([
                  entity.position.lon,
                  entity.position.lat,
                  0,
                  entity.position.lon,
                  entity.position.lat,
                  entity.position.altitude_m,
                ]),
                width: 1,
                material: Cesium.Color.fromCssColorString(color).withAlpha(0.7),
              }
            : undefined,
      });
    }

    viewer.scene.requestRender();
  }, [scenario, frame, selectedEntityId, status]);

  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || status !== "ready") return;
    viewer.entities.values
      .map((entity) => entity.id)
      .filter((id): id is string => typeof id === "string" && id.startsWith("trajectory:"))
      .forEach((id) => viewer.entities.removeById(id));
    if (selectedEntityId) {
      const positions = snapshots.flatMap((snapshot) => {
        const state = snapshot.entities.find((entity) => entity.id === selectedEntityId);
        return state ? [Cesium.Cartesian3.fromDegrees(state.position.lon, state.position.lat, state.position.altitude_m)] : [];
      });
      if (positions.length > 1) {
        viewer.entities.add({
          id: `trajectory:${selectedEntityId}`,
          polyline: {
            positions,
            width: 2,
            material: Cesium.Color.fromCssColorString("#d6a34a").withAlpha(0.72),
            clampToGround: false,
          },
        });
      }
    }
    viewer.scene.requestRender();
  }, [snapshots, selectedEntityId, status]);

  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || status !== "ready") return;
    viewer.entities.values
      .map((entity) => entity.id)
      .filter((id): id is string => typeof id === "string" && id.startsWith("event:"))
      .forEach((id) => viewer.entities.removeById(id));

    events.forEach((event, index) => {
      const location = eventLocation(event, snapshots);
      if (!location) return;
      const occurred = event.time_s <= activeTimeS + 1e-6;
      const selected = index === selectedEventIndex;
      viewer.entities.add({
        id: `event:${index}`,
        position: Cesium.Cartesian3.fromDegrees(location.lon, location.lat, Math.max(location.altitude_m, 0)),
        point: {
          pixelSize: selected ? 12 : 8,
          color: Cesium.Color.fromCssColorString(occurred ? "#d36b4f" : "#8b9aaa").withAlpha(occurred ? 0.95 : 0.45),
          outlineColor: Cesium.Color.fromCssColorString("#080b10"),
          outlineWidth: 1,
          disableDepthTestDistance: 0,
        },
        label: selected
          ? {
              text: event.event_type.replaceAll("_", " "),
              font: "12px Segoe UI, sans-serif",
              fillColor: Cesium.Color.fromCssColorString("#f0c7b8"),
              outlineColor: Cesium.Color.fromCssColorString("#080b10"),
              outlineWidth: 3,
              style: Cesium.LabelStyle.FILL_AND_OUTLINE,
              pixelOffset: new Cesium.Cartesian2(0, 18),
              distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 30_000_000),
              disableDepthTestDistance: 0,
            }
          : undefined,
      });
    });

    viewer.scene.requestRender();
  }, [snapshots, events, activeTimeS, selectedEventIndex, status]);

  return (
    <div className="globe-root">
      <div ref={containerRef} className="globe-canvas" />
      {status === "loading" ? <div className="globe-status">Loading globe…</div> : null}
      {status === "error" ? <div className="globe-status globe-error">{error ?? "Globe failed to start."}</div> : null}
    </div>
  );
}
