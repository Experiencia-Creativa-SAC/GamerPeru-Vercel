"use client";

import { ImageUp } from "lucide-react";
import { useRef, useState } from "react";
import { MediaBrowser } from "@/components/admin/media/media-browser";
import styles from "@/components/admin/media/media-library.module.css";
import type { MediaLibraryPage } from "@/lib/admin/media/library-contract";
import { uploadDirect } from "@/lib/media/direct-upload-client";
import { completeUpload, requestUpload } from "@/lib/media/upload-api-client";
import { directUploadAccept } from "@/lib/media/direct-upload-policy";

export function MediaLibrary({ initial }: { initial: MediaLibraryPage }) {
  const picker = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const [current, setCurrent] = useState("");
  const [progress, setProgress] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);

  const upload = async (files: File[]) => {
    if (inFlight.current || !files.length) return;
    setProgress("");
    if (files.length > 20) {
      setErrors(["Selecciona hasta 20 imágenes por subida."]);
      return;
    }
    inFlight.current = true;
    setErrors([]);
    const problems: string[] = [];
    let uploaded = 0;
    try {
      for (const file of files) {
        setCurrent(file.name);
        const result = await uploadDirect({
          purpose: "library_image",
          file,
          request: (input) =>
            requestUpload({
              purpose: "library_image",
              fileName: file.name.slice(0, 255),
              ...input,
            }),
          confirm: (input) => completeUpload({ purpose: "library_image", ...input }),
        });
        if (result.ok) uploaded += 1;
        else problems.push(file.name + " · " + result.error);
      }
    } finally {
      inFlight.current = false;
      setCurrent("");
      setErrors(problems);
      if (uploaded) {
        setProgress(uploaded === 1 ? "1 imagen registrada." : uploaded + " imágenes registradas.");
        setRevision((value) => value + 1);
      }
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1>Multimedia</h1>
          <p>Consulta y reutiliza las imágenes públicas de GamerPerú.</p>
        </div>
      </header>
      <div className={styles.upload}>
        <input
          ref={picker}
          type="file"
          multiple
          accept={directUploadAccept("library_image")}
          className={styles.srOnly}
          aria-hidden="true"
          tabIndex={-1}
          data-testid="library-file-input"
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            void upload(files).catch(() =>
              setErrors((current) => [...current, "La subida se interrumpió."])
            );
          }}
        />
        <button
          type="button"
          className={styles.primary}
          disabled={Boolean(current)}
          onClick={() => picker.current?.click()}
        >
          <ImageUp size={16} aria-hidden="true" /> Subir imágenes
        </button>
        <span role="status">{current ? "Subiendo " + current : progress}</span>
        {errors.length > 0 && (
          <ul role="alert" className={styles.error}>
            {errors.map((error, index) => (
              <li key={index}>{error}</li>
            ))}
          </ul>
        )}
      </div>
      <MediaBrowser key={revision} initial={revision === 0 ? initial : undefined} />
    </div>
  );
}
