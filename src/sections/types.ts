import type { SectionParams } from "@/lib/careerNavigation";

export type GoToSection = (
  id: string,
  params?: SectionParams,
) => void;

export interface SectionProps {
  go: GoToSection;
  params: URLSearchParams;
}
