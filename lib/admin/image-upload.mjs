/**
 * Limite de envio de imagens do painel (produtos, variantes, catálogo e banners): uma única fonte de verdade.
 *
 * Os envios passam pelo servidor do painel, e a Vercel recusa por defeito pedidos acima de 4,5 MB (erro 413), antes
 * de chegarem ao backend (que aceita 10 MB). Os 4 MB deixam folga para o resto do pedido.
 * É .mjs para poder ser importado também pelos testes em Node.
 */
export const IMAGE_UPLOAD_MAX_MB = 4;
export const IMAGE_UPLOAD_MAX_BYTES = IMAGE_UPLOAD_MAX_MB * 1024 * 1024;

export const IMAGE_TOO_LARGE_MESSAGE = `A imagem excede ${IMAGE_UPLOAD_MAX_MB} MB. Reduz o tamanho e tenta novamente.`;

/**
 * Divide os ficheiros em pedidos que cabem no limite, mantendo a ordem.
 * @template {{ size: number }} T
 * @param {T[]} files
 * @returns {T[][]}
 */
export function uploadBatches(files) {
  /** @type {T[][]} */
  const batches = [];
  let total = 0;
  for (const file of files) {
    if (!batches.length || total + file.size > IMAGE_UPLOAD_MAX_BYTES) {
      batches.push([]);
      total = 0;
    }
    batches[batches.length - 1].push(file);
    total += file.size;
  }
  return batches;
}
