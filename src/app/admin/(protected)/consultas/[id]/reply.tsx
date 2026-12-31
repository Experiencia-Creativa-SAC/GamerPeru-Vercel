"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { queueReply } from "@/lib/support/admin";
import s from "../../blog/blog.module.css";
function Send() {
  const { pending } = useFormStatus();
  return (
    <button className={s.primary} disabled={pending}>
      Enviar respuesta por correo
    </button>
  );
}
export function Reply({ id, token }: { id: string; token: string }) {
  const [text, setText] = useState(""),
    [preview, setPreview] = useState(false);
  return (
    <form
      action={queueReply.bind(null, id)}
      onSubmit={(event) => {
        if (!preview) event.preventDefault();
      }}
    >
      <input type="hidden" name="key" value={token} />
      <label>
        Respuesta al consumidor
        <textarea
          name="body"
          required
          maxLength={4000}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setPreview(false);
          }}
        />
      </label>
      {preview ? (
        <>
          <p style={{ whiteSpace: "pre-wrap" }}>{text}</p>
          <Send />
        </>
      ) : (
        <button
          type="button"
          className={s.secondary}
          disabled={!text.trim()}
          onClick={() => setPreview(true)}
        >
          Vista previa
        </button>
      )}
    </form>
  );
}
