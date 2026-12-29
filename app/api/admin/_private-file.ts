import { NextResponse } from "next/server";

import { forwardXsrfCookie, jsonError } from "@/app/api/admin/_utils";
import { weightFileType } from "@/lib/admin/weight-proxy";

/**
 * Ficheiro privado: os bytes seguem em stream (sem os carregar em memória). Só os tipos da lista fechada; nunca em
 * cache; o navegador não pode interpretar o ficheiro como outro tipo nem executar nada nele.
 */
export function privateFileResponse(backendResponse: Response) {
  const type = weightFileType(backendResponse.headers.get("content-type"));
  if (!type || !backendResponse.body) {
    void backendResponse.body?.cancel();
    return jsonError("O ficheiro nao pode ser mostrado.", 502);
  }
  const headers = new Headers({
    "Content-Type": type,
    "Cache-Control": "private, no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  const length = backendResponse.headers.get("content-length");
  if (length && /^\d+$/.test(length)) headers.set("Content-Length", length);
  const disposition = backendResponse.headers.get("content-disposition");
  if (disposition && /^inline; filename="[a-z0-9.-]+"$/.test(disposition)) headers.set("Content-Disposition", disposition);
  const response = new NextResponse(backendResponse.body, { status: 200, headers });
  forwardXsrfCookie(backendResponse, response);
  return response;
}
