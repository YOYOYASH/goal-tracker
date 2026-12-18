import {
  BookOpen,
  Briefcase,
  Code2,
  Dumbbell,
  Flame,
  Folder,
  HeartPulse,
  Inbox,
  PenTool,
  Rocket,
  Sparkles,
  Target,
} from "lucide-react";

const ICON_MAP = {
  target: Target,
  rocket: Rocket,
  flame: Flame,
  "pen-tool": PenTool,
  sparkles: Sparkles,
  "book-open": BookOpen,
  dumbbell: Dumbbell,
  "code-2": Code2,
  briefcase: Briefcase,
  "heart-pulse": HeartPulse,
  inbox: Inbox,
  folder: Folder,
} as const;

export const GOAL_ICON_OPTIONS = [
  { slug: "target", label: "Target" },
  { slug: "rocket", label: "Rocket" },
  { slug: "flame", label: "Flame" },
  { slug: "pen-tool", label: "Writing" },
  { slug: "code-2", label: "Engineering" },
  { slug: "book-open", label: "Learning" },
  { slug: "dumbbell", label: "Fitness" },
  { slug: "sparkles", label: "Growth" },
] as const;

export const GOAL_COLOR_OPTIONS = [
  { hex: "#2563EB", label: "Cobalt" },
  { hex: "#059669", label: "Emerald" },
  { hex: "#7C3AED", label: "Violet" },
  { hex: "#D97706", label: "Amber" },
  { hex: "#0D9488", label: "Teal" },
  { hex: "#BE123C", label: "Rose" },
] as const;

export function GoalIcon({
  slug,
  className = "h-4 w-4",
  color,
}: {
  slug: string;
  className?: string;
  color?: string;
}) {
  const Icon = ICON_MAP[slug as keyof typeof ICON_MAP] || Target;
  return <Icon className={className} style={color ? { color } : undefined} aria-hidden="true" />;
}
