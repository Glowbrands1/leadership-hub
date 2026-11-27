import type { AttachmentAdapter } from "@assistant-ui/react";
import { MAX_FILE_BYTES } from "@/lib/assistant/config";
import { ATTACH_ACCEPT, resolveAttachment } from "@/lib/assistant/attachment-types";

export { ATTACH_ACCEPT };

/** Why a file can't be attached (unsupported type, old .doc/.xls, over 10 MB), or undefined when it can. */
export function attachmentProblem(file: { name: string; type: string; size: number }): string | undefined {
  const resolved = resolveAttachment(file.name, file.type);
  if (!resolved.ok) return resolved.problem;
  if (file.size > MAX_FILE_BYTES) return `${file.name} is larger than 10 MB.`;
}

function toDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** Longest edge sent to the model. Claude downsizes anything past ~1568 px anyway; 2000 keeps small text in screenshots sharp. */
export const MAX_IMAGE_EDGE = 2000;

/** Target size for one image as base64 (Claude's per-image limit is 5 MB; the whole request must also stay under Vercel's ~4.5 MB). */
const IMAGE_BUDGET = 1_500_000;

/**
 * Re-encodes an image in the browser as a JPEG on white, at most MAX_IMAGE_EDGE px: a damaged, mislabelled (a ".png" that is
 * really HEIC or WebP), animated or very large image is the usual reason the model answers "Could not process image". If the
 * browser can't decode it either, it throws a plain message so the person knows which file is the problem.
 */
async function normalizedImage(file: File): Promise<string> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return toDataUrl(file);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`${file.name} couldn't be opened as an image. Try saving it as a PNG or JPG (or take a screenshot of it) and attach that.`);
  }
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    return toDataUrl(file);
  }
  ctx.fillStyle = "#fff"; // transparent PNGs would otherwise turn black as JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let url = canvas.toDataURL("image/jpeg", 0.9);
  if (url.length > IMAGE_BUDGET) url = canvas.toDataURL("image/jpeg", 0.75);
  return url;
}

/**
 * Images and PDFs (≤ 10 MB) are sent to the model as AI SDK `file`/`image` parts; Claude reads them natively. Word, Excel,
 * CSV and text files are sent as `file` parts with their real media type (from the extension when the browser gives none or
 * a wrong one) and the assistant route reads them into text for the model (file-text.server.ts).
 */
export const assistantAttachmentAdapter: AttachmentAdapter = {
  accept: ATTACH_ACCEPT,
  async add({ file }) {
    const problem = attachmentProblem(file);
    if (problem) throw new Error(problem);
    const resolved = resolveAttachment(file.name, file.type);
    const contentType = resolved.ok ? resolved.mediaType : file.type;
    return {
      id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
      type: contentType.startsWith("image/") ? "image" : "document",
      name: file.name,
      contentType,
      file,
      status: { type: "requires-action", reason: "composer-send" },
    };
  },
  async send(attachment) {
    const resolved = resolveAttachment(attachment.file.name, attachment.file.type);
    const isImage = resolved.ok && resolved.kind === "image";
    const url = isImage ? await normalizedImage(attachment.file) : await toDataUrl(attachment.file);
    // assistant-ui labels an image with the attachment's contentType ahead of its bytes, so the label must follow what is
    // actually sent (the re-encoded JPEG), never the browser's guess from the file name. Other files are labelled with
    // their resolved type: a .csv from Windows says application/vnd.ms-excel, a .md often nothing.
    const sentType = isImage ? (/^data:([^;,]+)/.exec(url)?.[1] ?? attachment.file.type) : resolved.ok ? resolved.mediaType : attachment.file.type;
    return {
      ...attachment,
      contentType: sentType,
      status: { type: "complete" },
      content: isImage
        ? [{ type: "image", image: url, filename: attachment.name }]
        : [{ type: "file", data: url.split(",")[1] ?? "", mimeType: sentType, filename: attachment.name }],
    };
  },
  async remove() {},
};
