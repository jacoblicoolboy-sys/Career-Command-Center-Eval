type ProjectFrameProps = {
  title: string;
  src: string;
};

export default function ProjectFrame({ title, src }: ProjectFrameProps) {
  return (
    <iframe
      title={title}
      src={src}
      className="block h-[calc(100dvh-104px)] w-full border-0 bg-white md:h-[calc(100dvh-56px)]"
      allow="clipboard-read; clipboard-write"
    />
  );
}
