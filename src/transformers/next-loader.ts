import { buildTransformUrl } from "../core/build-transform-url";

/** The props Next.js passes to an `<Image>` loader. */
export interface ImageLoaderProps {
  src: string;
  width: number;
  quality?: number;
}

/**
 * Loader for Next.js `<Image>`: serves each requested width through Get Pronto's
 * transforms, with automatic format and quality.
 *
 * Synchronous, credential-free and makes no API call — like `imageProps`, it only
 * rewrites a URL. Relative paths (e.g. `/logo.png` from `public/`) are returned
 * unchanged, so it can be set app-wide with `images.loaderFile` even when some
 * images aren't on Get Pronto.
 *
 * Every distinct width is a separate transform against your quota, so trimming
 * Next's `images.deviceSizes` / `images.imageSizes` keeps the count down.
 */
export function getprontoLoader({ src, width, quality }: ImageLoaderProps): string {
  if (!/^https?:\/\//i.test(src)) {
    return src;
  }

  return buildTransformUrl(src, {
    w: width,
    q: quality ?? "auto",
    format: "auto",
  });
}
