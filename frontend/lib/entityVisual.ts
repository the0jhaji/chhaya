export type MarkerShape = "triangle" | "diamond" | "circle" | "square";

const TYPE_COLORS: Record<string, string> = {
  survey_craft: "#d6a34a",
  courier: "#d6a34a",
  observation_platform: "#e2c27a",
  drift_marker: "#7eb8c9",
  buoy: "#c5d0da",
  relay_post: "#c5d0da",
  observation_post: "#c5d0da",
};

const TYPE_SHAPES: Record<string, MarkerShape> = {
  survey_craft: "triangle",
  courier: "triangle",
  observation_platform: "diamond",
  drift_marker: "circle",
  buoy: "square",
  relay_post: "square",
  observation_post: "square",
};

export function colorForEntity(entityType: string, status: string): string {
  if (status === "constrained") return "#d36b4f";
  if (status === "idle" || status === "standby") return "#8b9aaa";
  return TYPE_COLORS[entityType] ?? "#d6a34a";
}

export function shapeForEntity(entityType: string): MarkerShape {
  return TYPE_SHAPES[entityType] ?? "circle";
}

export function markerImage(shape: MarkerShape, fill: string): string {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) return "";
  context.clearRect(0, 0, 64, 64);
  context.fillStyle = fill;
  context.strokeStyle = "#080b10";
  context.lineWidth = 6;
  context.beginPath();
  if (shape === "circle") {
    context.arc(32, 32, 18, 0, Math.PI * 2);
  } else if (shape === "square") {
    context.rect(16, 16, 32, 32);
  } else if (shape === "diamond") {
    context.moveTo(32, 10);
    context.lineTo(54, 32);
    context.lineTo(32, 54);
    context.lineTo(10, 32);
    context.closePath();
  } else {
    context.moveTo(32, 8);
    context.lineTo(56, 50);
    context.lineTo(8, 50);
    context.closePath();
  }
  context.fill();
  context.stroke();
  return canvas.toDataURL();
}
