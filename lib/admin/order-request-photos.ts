// Legendas das fotos de um pedido por link: a que produto pertence cada foto.
//
// A ligação foto→produto não está numa coluna própria. O Client escreve-a no texto do pedido
// (originalRawMessage), num bloco por produto:
//
//   Produto 2 — SHEIN — Quantidade: 1
//   https://…
//   Fotos 4, 5, 6 (anexadas ao pedido)
//
// e as fotos ficam guardadas por essa mesma ordem. Aqui só se lê esse texto: se ele não bater certo
// com as fotos guardadas, a legenda fica só com o número da foto, para nunca indicar o produto errado.
//
// Este ficheiro não importa nada, para poder ser testado directamente com `node --test`.

export type RequestPhotoLabel = {
  /** Número da foto no pedido (1, 2, 3…), igual ao que aparece no texto do pedido. */
  photoNumber: number;
  /** Produto a que a foto pertence, ou null quando não se consegue saber com segurança. */
  productNumber: number | null;
  label: string;
};

const PRODUCT_HEADING = /^Produto (\d{1,2}) [—–-] /;
const PHOTOS_LINE = /^Fotos? (\d{1,2}(?:, \d{1,2})*) \(anexadas ao pedido\)$/;
const LINK = /https?:\/\/\S+/g;

export function describeRequestPhotos(originalRawMessage: string | null | undefined, photoCount: number): RequestPhotoLabel[] {
  const total = Number.isInteger(photoCount) && photoCount > 0 ? photoCount : 0;
  const text = String(originalRawMessage ?? "");
  const lines = text.split(/\r?\n/).map((line) => line.trim());

  const productByPhoto = new Map<number, number>();
  let hasProductBlocks = false;
  let consistent = true;
  let currentProduct: number | null = null;

  for (const line of lines) {
    const heading = PRODUCT_HEADING.exec(line);
    if (heading) {
      hasProductBlocks = true;
      currentProduct = Number(heading[1]);
      continue;
    }
    const photos = PHOTOS_LINE.exec(line);
    if (!photos || currentProduct === null) continue;
    for (const value of photos[1].split(", ")) {
      const photoNumber = Number(value);
      // Foto repetida ou que não existe: o texto não corresponde às fotos guardadas.
      if (photoNumber < 1 || photoNumber > total || productByPhoto.has(photoNumber)) consistent = false;
      productByPhoto.set(photoNumber, currentProduct);
    }
  }

  // Pedido com um só produto (formato sem blocos): todas as fotos são desse produto.
  const singleProduct = !hasProductBlocks && (text.match(LINK)?.length ?? 0) <= 1;

  return Array.from({ length: total }, (_, index) => {
    const photoNumber = index + 1;
    const productNumber = singleProduct
      ? 1
      : hasProductBlocks && consistent
        ? productByPhoto.get(photoNumber) ?? null
        : null;
    return {
      photoNumber,
      productNumber,
      label: productNumber ? `Produto ${productNumber} — Foto ${photoNumber}` : `Foto ${photoNumber}`,
    };
  });
}
