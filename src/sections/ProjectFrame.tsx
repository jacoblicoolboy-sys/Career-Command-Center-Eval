import { cn } from "@/lib/utils";

type ProjectFrameProps = {
  title: string;
  src: string;
  allow?: string;
  className?: string;
};

export default function ProjectFrame({ title, src, allow = "clipboard-read; clipboard-write", className }: ProjectFrameProps) {
  return (
    <iframe
      title={title}
      src={src}
      className={cn("block h-[calc(100dvh-104px)] w-full border-0 bg-white md:h-[calc(100dvh-56px)]", className)}
      allow={allow}
    />
  );
}
