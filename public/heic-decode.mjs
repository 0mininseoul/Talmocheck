import buildLibheif from './vendor/heic-to-1.5.2/libheif-csp.mjs';
export const MAX_PIXELS = 40_000_000;
// libheif applies the HEIF item's rotation/mirroring during display. Decode the
// primary image, not thumbnails, depth maps, or arbitrary first collection items.
export async function decodeHeicPixels(buffer, { pixelLimit = MAX_PIXELS } = {}) {
  const lib = buildLibheif({ print() {}, printErr() {} });
  let decoder, images;
  try {
    decoder = new lib.HeifDecoder(); images = decoder.decode(buffer);
    const image = images.find(value => value.is_primary()) || images[0];
    if (!image) throw new Error('사진 데이터를 읽지 못했어요. 다른 사진으로 다시 시도해주세요.');
    const width = image.get_width(), height = image.get_height();
    if (!width || !height || width * height > pixelLimit) throw new Error('사진 해상도가 너무 커요. 4천만 화소 이하의 사진을 선택해주세요.');
    const output = { width, height, data: new Uint8ClampedArray(width * height * 4) };
    const pixels = await new Promise((resolve, reject) => image.display(output, value => value ? resolve(value) : reject(new Error('사진 데이터를 읽지 못했어요. 다른 사진으로 다시 시도해주세요.'))));
    return pixels;
  } finally {
    for (const image of images || []) image.free();
    if (decoder?.decoder) lib.heif_context_free(decoder.decoder);
  }
}
