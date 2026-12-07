import React, { useState, useRef } from "react";
import { Paperclip, FileText, Image as ImageIcon, X, AlertCircle, CheckCircle2 } from "lucide-react";

interface FileUploadAttachmentProps {
  selectedFile: File | null;
  onFileSelect: (file: File | null) => void;
  maxSizeBytes?: number; // Default 2MB (2 * 1024 * 1024)
  label?: string;
  accept?: string;
  disabled?: boolean;
}

export function FileUploadAttachment({
  selectedFile,
  onFileSelect,
  maxSizeBytes = 2 * 1024 * 1024, // 2 MB
  label = "Attach Document or Image",
  accept = ".pdf,.doc,.docx,.txt,.log,.csv,.xlsx,.png,.jpg,.jpeg,.webp",
  disabled = false,
}: FileUploadAttachmentProps) {
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const validateAndSetFile = (file: File) => {
    setError(null);
    if (file.size > maxSizeBytes) {
      const maxSizeMB = (maxSizeBytes / (1024 * 1024)).toFixed(0);
      const currentSizeStr = formatFileSize(file.size);
      setError(`"${file.name}" (${currentSizeStr}) exceeds the maximum allowed file size of ${maxSizeMB} MB.`);
      onFileSelect(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    onFileSelect(file);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      validateAndSetFile(e.target.files[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!disabled) setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (disabled) return;
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      validateAndSetFile(e.dataTransfer.files[0]);
    }
  };

  const handleRemove = () => {
    setError(null);
    onFileSelect(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const isImage = selectedFile?.type?.startsWith("image/") || /\.(png|jpe?g|webp|gif|svg)$/i.test(selectedFile?.name || "");

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label className="block text-xs font-bold text-slate-700">
          {label}
        </label>
        <span className="text-[10.5px] font-semibold text-slate-500">
          Max limit: {(maxSizeBytes / (1024 * 1024)).toFixed(0)} MB
        </span>
      </div>

      {!selectedFile ? (
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => !disabled && fileInputRef.current?.click()}
          className={`flex flex-col items-center justify-center p-3 rounded-lg border-2 border-dashed transition cursor-pointer ${
            isDragging
              ? "border-[#1F6FEB] bg-blue-50/60"
              : "border-slate-300 hover:border-[#1F6FEB] hover:bg-slate-50/80 bg-white"
          } ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept={accept}
            disabled={disabled}
            onChange={handleInputChange}
            className="hidden"
          />
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <Paperclip className="w-3.5 h-3.5 text-[#0B3D91]" />
            <span>Click to upload or drag & drop</span>
          </div>
          <p className="text-[10px] text-slate-400 mt-0.5">
            Documents (PDF, DOCX, TXT, LOG) or Images (PNG, JPG, WEBP) up to 2 MB
          </p>
        </div>
      ) : (
        <div className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs shadow-2xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-1.5 bg-[#EEF6FD] text-[#0B3D91] rounded-md shrink-0 border border-[#CFE3F6]">
              {isImage ? (
                <ImageIcon className="w-4 h-4 text-[#0B3D91]" />
              ) : (
                <FileText className="w-4 h-4 text-[#0B3D91]" />
              )}
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-slate-900 truncate text-xs" title={selectedFile.name}>
                {selectedFile.name}
              </p>
              <div className="flex items-center gap-2 text-[10.5px] text-slate-500">
                <span>{formatFileSize(selectedFile.size)}</span>
                <span className="text-emerald-700 font-semibold inline-flex items-center gap-0.5">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                  Within 2MB limit
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={handleRemove}
            className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition cursor-pointer shrink-0 ml-2"
            title="Remove attached file"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="p-2 bg-rose-50 border border-rose-200 rounded-md text-xs font-medium text-rose-700 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}

