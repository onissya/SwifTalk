"use client";

import { useEffect, useRef, useState } from "react";
import { fetchPrivateImage } from "@/lib/api";

export function PrivateImage({
  src,
  alt,
  className,
  onError,
}: {
  src: string;
  alt: string;
  className?: string;
  onError?: () => void;
}) {
  const [image, setImage] = useState({ src: "", url: "" });
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    const abort = new AbortController();
    let currentUrl = "";
    void fetchPrivateImage(src, abort.signal)
      .then((blob) => {
        if (abort.signal.aborted) return;
        currentUrl = URL.createObjectURL(blob);
        setImage({ src, url: currentUrl });
      })
      .catch(() => {
        if (!abort.signal.aborted) onErrorRef.current?.();
      });
    return () => {
      abort.abort();
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [src]);

  return image.src === src && image.url ? (
    // Authenticated blob URLs need a native image element rather than Next optimization.
    // eslint-disable-next-line @next/next/no-img-element
    <img className={className} src={image.url} alt={alt} />
  ) : null;
}

export function Avatar({
  src,
  fallback,
  className = "",
  label,
  refreshKey = 0,
}: {
  src: string | null;
  fallback: string;
  className?: string;
  label: string;
  refreshKey?: number;
}) {
  const [failedKey, setFailedKey] = useState("");
  const imageKey = `${src}:${refreshKey}`;
  const failed = Boolean(src) && failedKey === imageKey;
  return (
    <span className={`avatar ${className}`} role="img" aria-label={label}>
      {src && !failed ? (
        <PrivateImage
          key={`${src}:${refreshKey}`}
          src={src}
          alt=""
          onError={() => setFailedKey(imageKey)}
        />
      ) : (
        fallback
      )}
    </span>
  );
}

export function AttachmentImage({ src }: { src: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  return failedSrc === src ? (
    <p className="image-unavailable" role="status">
      Фото сейчас недоступно.
    </p>
  ) : (
    <PrivateImage
      src={src}
      alt="Прикреплённое фото"
      className="message-image"
      onError={() => setFailedSrc(src)}
    />
  );
}
