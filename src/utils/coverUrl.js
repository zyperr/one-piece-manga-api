// Cloudinary builds resized images on the fly from the original: the transformation goes in the URL,
// right after "/image/upload/". The database keeps the original URL; the API delivers the reduced one.
const UPLOAD_SEGMENT = "/image/upload/";

// c_limit: never enlarge, only shrink | q_auto: best quality for the size | f_auto: webp/avif when the client supports it
const transformation = (width) => `c_limit,w_${width},q_auto,f_auto`;

export const isCloudinaryUrl = (url) => typeof url === "string" && url.includes(UPLOAD_SEGMENT);

export function reducedCoverUrl(url, width) {
    if (!isCloudinaryUrl(url) || url.includes(`${UPLOAD_SEGMENT}c_limit,`)) return url;
    return url.replace(UPLOAD_SEGMENT, `${UPLOAD_SEGMENT}${transformation(width)}/`);
}

// { Cover: original } -> { Cover: reduced, CoverOriginal: original }. Anything that is not a Cloudinary image is left alone.
export function withDeliveryCover(item, width) {
    if (!isCloudinaryUrl(item.Cover)) return item;
    return { ...item, Cover: reducedCoverUrl(item.Cover, width), CoverOriginal: item.Cover };
}

// { Image: original } -> { Image: reduced, ImageOriginal: original }. Same rules as the covers: only Cloudinary images change.
export function withDeliveryImage(item, width) {
    if (!isCloudinaryUrl(item.Image)) return item;
    return { ...item, Image: reducedCoverUrl(item.Image, width), ImageOriginal: item.Image };
}
