type ProjectFrameProps = {
  title: string;
  src: string;
  allow?: string;
  className?: string;
};

export default function ProjectFrame({
  title,
  src,
  allow = "clipboard-read; clipboard-write",
  className = "h-[calc(100dvh-104px)] md:h-[calc(100dvh-56px)]",
}: ProjectFrameProps) {
  return (
    <iframe
      title={title}
      src={src}
      className={`block w-full border-0 bg-white ${className}`}
      allow={allow}
    />
  );
}
