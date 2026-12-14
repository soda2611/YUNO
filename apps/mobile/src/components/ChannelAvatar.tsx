import { useEffect, useState } from 'react';

interface ChannelAvatarProps {
  title: string;
  src?: string | null;
  className?: string;
  textClassName?: string;
}

export function ChannelAvatar({
  title,
  src,
  className = 'h-9 w-9',
  textClassName = 'text-xs font-semibold text-zinc-200',
}: ChannelAvatarProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const initial = (title || 'Y').trim().charAt(0).toUpperCase();

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={title}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`shrink-0 rounded-full bg-[#1E1E24] object-cover ${className}`}
      />
    );
  }

  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-full bg-[#1E1E24] ${className} ${textClassName}`}
      aria-hidden="true"
    >
      {initial}
    </div>
  );
}
