"use client"

import { useState } from "react"
import Image from "next/image"
import clsx from "clsx"
import type { PostImage } from "@/entities/post/model/post.types"
import { Icon } from "@/shared/ui/Icon"
import s from "./PostCard.module.css"

export function PostMedia({
  images,
  onOpen,
  className,
}: {
  images: PostImage[]
  onOpen?: (trigger: HTMLButtonElement) => void
  className?: string
}) {
  const [index, setIndex] = useState(0)
  const [failedUrl, setFailedUrl] = useState<string>()
  const image = images[index]
  return (
    <div className={clsx(s.media_side, className)}>
      <button
        type="button"
        className={s.mediaOpen}
        onClick={(event) => {
          event.stopPropagation()
          onOpen?.(event.currentTarget)
        }}
        aria-label="View publication"
        disabled={!onOpen}
      >
        {image?.url && failedUrl !== image.url ? (
          <Image
            src={image.url}
            alt={`Post image ${index + 1}`}
            fill
            sizes="(max-width: 768px) 100vw, 491px"
            className={s.main_image}
            onError={() => setFailedUrl(image.url)}
          />
        ) : (
          <span className={s.image_placeholder}>{image?.url ? "Image unavailable" : "No image"}</span>
        )}
      </button>
      {index > 0 && (
        <button
          type="button"
          className={clsx(s.arrow_btn, s.arrow_left)}
          aria-label="Previous image"
          onClick={(event) => {
            event.stopPropagation()
            setIndex(index - 1)
          }}
        >
          <Icon name="arrow-ios-back-outline" />
        </button>
      )}
      {index < images.length - 1 && (
        <button
          type="button"
          className={clsx(s.arrow_btn, s.arrow_right)}
          aria-label="Next image"
          onClick={(event) => {
            event.stopPropagation()
            setIndex(index + 1)
          }}
        >
          <Icon name="arrow-ios-forward" />
        </button>
      )}
      {images.length > 1 && (
        <div className={s.dots_container}>
          {images.map((image, i) => (
            <button
              type="button"
              key={image.id}
              aria-label={`Go to slide ${i + 1}`}
              aria-pressed={i === index}
              className={clsx(s.dot, i === index && s.dot_active)}
              onClick={(event) => {
                event.stopPropagation()
                setIndex(i)
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}
