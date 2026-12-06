"use client";

import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { apiBaseUrl } from "@/lib/api";

type UploadPanelProps = {
  accessToken: string;
};

type MediaKind = "image" | "video";

type UploadMetadata = {
  contentType: string;
  kind: MediaKind;
};

type UploadedMedia = {
  fileName: string;
  fileUrl: string;
  previewUrl: string;
  kind: MediaKind;
};

type Notice = {
  type: "error" | "success";
  text: string;
};

type UploadPhase = "presign" | "upload" | null;

const mediaTypesByExtension: Record<string, UploadMetadata> = {
  bmp: { contentType: "image/bmp", kind: "image" },
  gif: { contentType: "image/gif", kind: "image" },
  heic: { contentType: "image/heic", kind: "image" },
  heif: { contentType: "image/heif", kind: "image" },
  jpeg: { contentType: "image/jpeg", kind: "image" },
  jpg: { contentType: "image/jpeg", kind: "image" },
  mpeg: { contentType: "video/mpeg", kind: "video" },
  mpg: { contentType: "video/mpeg", kind: "video" },
  mp4: { contentType: "video/mp4", kind: "video" },
  png: { contentType: "image/png", kind: "image" },
  svg: { contentType: "image/svg+xml", kind: "image" },
  webm: { contentType: "video/webm", kind: "video" },
  webp: { contentType: "image/webp", kind: "image" },
};

const acceptedMediaTypes = Object.values(mediaTypesByExtension)
  .map(({ contentType }) => contentType)
  .filter((contentType, index, types) => types.indexOf(contentType) === index)
  .join(",");

function getUploadMetadata(file: File): UploadMetadata | null {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const metadata = mediaTypesByExtension[extension];

  if (!metadata) {
    return null;
  }

  return file.type === metadata.contentType || !file.type
    ? metadata
    : null;
}

function getApiMessage(payload: unknown): string | undefined {
  if (typeof payload !== "object" || payload === null || !("message" in payload)) {
    return undefined;
  }

  const { message } = payload;
  if (typeof message === "string") {
    return message;
  }
  if (Array.isArray(message) && message.every((item) => typeof item === "string")) {
    return message.join(". ");
  }

  return undefined;
}

function isPresignResponse(
  payload: unknown,
): payload is { uploadUrl: string; fileUrl: string } {
  return (
    typeof payload === "object" &&
    payload !== null &&
    "uploadUrl" in payload &&
    typeof payload.uploadUrl === "string" &&
    "fileUrl" in payload &&
    typeof payload.fileUrl === "string"
  );
}

function formatFileSize(size: number): string {
  if (size < 1024 * 1024) {
    return `${Math.max(1, Math.round(size / 1024))} KB`;
  }

  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export default function UploadPanel({ accessToken }: UploadPanelProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadPath, setUploadPath] = useState("uploads");
  const [uploadedMedia, setUploadedMedia] = useState<UploadedMedia | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [phase, setPhase] = useState<UploadPhase>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const localPreviewUrl = useRef<string | null>(null);
  const isUploading = phase !== null;

  useEffect(
    () => () => {
      if (localPreviewUrl.current) {
        URL.revokeObjectURL(localPreviewUrl.current);
      }
    },
    [],
  );

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";

    if (!file) {
      return;
    }

    if (localPreviewUrl.current) {
      URL.revokeObjectURL(localPreviewUrl.current);
    }

    localPreviewUrl.current = URL.createObjectURL(file);
    setSelectedFile(file);
    setUploadedMedia(null);
    setPreviewFailed(false);
    setNotice(
      getUploadMetadata(file)
        ? null
        : {
            type: "error",
            text: "Định dạng chưa được hỗ trợ. Hãy chọn ảnh BMP, GIF, HEIC, HEIF, JPEG, PNG, SVG, WebP hoặc video MPEG, MP4, WebM.",
          },
    );
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);

    if (!selectedFile) {
      setNotice({ type: "error", text: "Hãy chọn một ảnh hoặc video trước." });
      return;
    }

    const metadata = getUploadMetadata(selectedFile);
    if (!metadata) {
      setNotice({ type: "error", text: "Định dạng file này chưa được hỗ trợ." });
      return;
    }

    let uploadStage: "presign" | "s3" = "presign";
    setPhase("presign");

    try {
      const presignResponse = await fetch(`${apiBaseUrl}/upload/presign`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          fileName: selectedFile.name,
          contentType: metadata.contentType,
          uploadPath: uploadPath.trim() || undefined,
        }),
      });

      let presignPayload: unknown;
      try {
        presignPayload = await presignResponse.json();
      } catch {
        presignPayload = null;
      }

      if (!presignResponse.ok) {
        throw new Error(
          getApiMessage(presignPayload) ??
            `Nest API không cấp được presigned URL (mã ${presignResponse.status}).`,
        );
      }

      if (!isPresignResponse(presignPayload)) {
        throw new Error("Nest API trả về presigned URL không hợp lệ.");
      }

      uploadStage = "s3";
      setPhase("upload");

      const uploadResponse = await fetch(presignPayload.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": metadata.contentType },
        body: selectedFile,
      });

      if (!uploadResponse.ok) {
        throw new Error(
          `S3 từ chối upload (mã ${uploadResponse.status}). Kiểm tra quyền IAM, bucket và Content-Type.`,
        );
      }

      const previewUrl = localPreviewUrl.current;
      if (!previewUrl) {
        throw new Error("Upload thành công nhưng không tạo được preview cho file.");
      }

      setUploadedMedia({
        fileName: selectedFile.name,
        fileUrl: presignPayload.fileUrl,
        previewUrl,
        kind: metadata.kind,
      });
      setPreviewFailed(false);
      setNotice({ type: "success", text: "Upload lên S3 thành công." });
    } catch (error) {
      const message =
        error instanceof TypeError
          ? uploadStage === "presign"
            ? "Không thể kết nối Nest API. Kiểm tra NEXT_PUBLIC_API_URL và trạng thái đăng nhập."
            : "Không thể upload lên S3 từ trình duyệt. Kiểm tra CORS của bucket (cho phép PUT từ origin FE và header Content-Type)."
          : error instanceof Error
            ? error.message
            : "Upload thất bại. Vui lòng thử lại.";

      setNotice({ type: "error", text: message });
    } finally {
      setPhase(null);
    }
  }

  function handlePreviewError() {
    if (!previewFailed) {
      setPreviewFailed(true);
    }
  }

  const previewSource = uploadedMedia
    ? previewFailed
      ? uploadedMedia.previewUrl
      : uploadedMedia.fileUrl
    : "";

  return (
    <section className="upload-panel" aria-labelledby="upload-heading">
      <div className="upload-panel-heading">
        <div>
          <span className="home-status-label">S3 MEDIA TEST</span>
          <h2 id="upload-heading">Tải ảnh hoặc video lên</h2>
          <p>
            Nest API cấp presigned URL; trình duyệt upload file trực tiếp lên S3.
          </p>
        </div>
        <span className="upload-panel-icon" aria-hidden="true">
          ↑
        </span>
      </div>

      <form className="upload-form" onSubmit={handleUpload}>
        <label className="upload-field">
          <span>Ảnh hoặc video</span>
          <input
            type="file"
            accept={acceptedMediaTypes}
            onChange={handleFileChange}
            disabled={isUploading}
          />
          <small>
            {selectedFile
              ? `${selectedFile.name} · ${formatFileSize(selectedFile.size)}`
              : "Chọn JPEG, PNG, WebP, MP4 hoặc WebM"}
          </small>
        </label>

        <label className="upload-field">
          <span>Thư mục S3 (không bắt buộc)</span>
          <input
            type="text"
            value={uploadPath}
            onChange={(event) => setUploadPath(event.target.value)}
            placeholder="uploads"
            maxLength={200}
            disabled={isUploading}
          />
        </label>

        <button
          className="upload-submit"
          type="submit"
          disabled={isUploading || !selectedFile}
        >
          {phase === "presign"
            ? "Đang xin URL..."
            : phase === "upload"
              ? "Đang upload lên S3..."
              : "Upload lên S3"}
        </button>
      </form>

      {phase && (
        <p className="upload-progress" role="status" aria-live="polite">
          {phase === "presign"
            ? "Đang yêu cầu presigned URL từ Nest API..."
            : "Đang gửi file trực tiếp đến S3..."}
        </p>
      )}

      {notice && (
        <p className={`upload-notice ${notice.type}`} role="status" aria-live="polite">
          {notice.text}
        </p>
      )}

      {uploadedMedia && (
        <div className="uploaded-media">
          <div className="uploaded-media-heading">
            <div>
              <span className="home-status-label">UPLOAD HOÀN TẤT</span>
              <p>{uploadedMedia.fileName}</p>
            </div>
            <a href={uploadedMedia.fileUrl} target="_blank" rel="noreferrer">
              Mở URL S3 ↗
            </a>
          </div>

          {uploadedMedia.kind === "image" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className="uploaded-preview"
              src={previewSource}
              alt={`Preview ${uploadedMedia.fileName}`}
              onError={handlePreviewError}
            />
          ) : (
            <video
              className="uploaded-preview"
              src={previewSource}
              controls
              playsInline
              onError={handlePreviewError}
            >
              Trình duyệt không hỗ trợ phát video.
            </video>
          )}

          {previewFailed && (
            <p className="preview-fallback">
              URL S3 không đọc được từ trình duyệt; đang hiển thị bản local. Nếu bucket
              private, cần CloudFront hoặc presigned URL tải xuống để xem file từ S3.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
