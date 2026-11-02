import type { AttachmentAdapter } from "@assistant-ui/react";
import { MAX_FILE_BYTES } from "@/lib/assistant/config";

const OK = /^(image\/(png|jpe?g|gif|webp)|application\/pdf)$/;

export function attachmentProblem(file: { name: string; type: string; size: number }): string | undefined {
  if (!OK.test(file.type)) return `${file.name}: only images (PNG, JPG, GIF, WebP) and PDFs can be attached.`;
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

/**
 * Images and PDFs (≤ 10 MB) are sent to the model as AI SDK `file`/`image` parts;
 * Claude reads PDFs natively, so there is no server-side parsing.
 */
export const assistantAttachmentAdapter: AttachmentAdapter = {
  accept: "image/png,image/jpeg,image/gif,image/webp,application/pdf",
  async add({ file }) {
    const problem = attachmentProblem(file);
    if (problem) throw new Error(problem);
    return {
      id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
      type: file.type.startsWith("image/") ? "image" : "document",
      name: file.name,
      contentType: file.type,
      file,
      status: { type: "requires-action", reason: "composer-send" },
    };
  },
  async send(attachment) {
    const url = await toDataUrl(attachment.file);
    const isImage = attachment.file.type.startsWith("image/");
    return {
      ...attachment,
      status: { type: "complete" },
      content: isImage
        ? [{ type: "image", image: url, filename: attachment.name }]
        : [{ type: "file", data: url.split(",")[1] ?? "", mimeType: attachment.file.type, filename: attachment.name }],
    };
  },
  async remove() {},
};

