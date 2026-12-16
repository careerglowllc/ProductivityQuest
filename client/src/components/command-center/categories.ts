import { Brain, DollarSign, Dumbbell, HeartHandshake } from "lucide-react";
import { commandCategoryLabels } from "@shared/command-center";

// The four categories, in the order the tabs and the Overview show them.
export const categories = [
  { id: "finance", label: commandCategoryLabels.finance, code: "01 / CAPITAL", icon: DollarSign },
  { id: "mental-health", label: commandCategoryLabels["mental-health"], code: "02 / CLARITY", icon: Brain },
  { id: "fitness", label: commandCategoryLabels.fitness, code: "03 / CAPACITY", icon: Dumbbell },
  { id: "relationships", label: commandCategoryLabels.relationships, code: "04 / CONNECTION", icon: HeartHandshake },
] as const;
