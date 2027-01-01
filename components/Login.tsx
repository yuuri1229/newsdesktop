"use client";

import { useState, type FormEvent } from "react";
import { authMessage, login, logout, logoutEverywhere, register, useSession } from "@/lib/auth";
import { Icon } from "./Icon";

/** ログインしていないときに、中身の代わりに出す */
export function LoginBox({ what }: { what: string }) {
  const [first, setFirst] = useState(false);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setProblem("");
    try {
      await action();
    } catch (e) {
      setProblem(authMessage((e as Error).message));
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(() => register(key.trim()));
  };
  return (
    <div className="login">
      <Icon name="lock" size={40} />
      <p>
        <b>{what}にはログインが必要です</b>
      </p>
      {first ? (
        <form onSubmit={submit}>
          <label>
            登録用の合言葉（LOGIN_KEY）
            <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} required autoFocus />
          </label>
          <button className="login-main" disabled={busy}>
            {busy ? "確認中…" : "パスキーを登録"}
          </button>
        </form>
      ) : (
        <button className="login-main" disabled={busy} onClick={() => run(login)}>
          {busy ? "確認中…" : "Touch ID / Face ID でログイン"}
        </button>
      )}
      {problem && (
        <p className="err" role="alert">
          {problem}
        </p>
      )}
      <button
        className="login-sub"
        onClick={() => {
          setFirst(!first);
          setProblem("");
        }}
      >
        {first ? "登録済みの方はログインへ" : "はじめて使う（パスキーを登録）"}
      </button>
    </div>
  );
}

/** ログイン中だけ出すログアウトのメニュー */
export function LogoutMenu() {
  const session = useSession();
  const [problem, setProblem] = useState("");
  if (!session) return null;
  return (
    <details className="logout">
      <summary className="nav-btn">
        <Icon name="lock" size={16} /> ログイン中
      </summary>
      <div className="panel">
        <button className="nav-btn" onClick={logout}>
          この端末をログアウト
        </button>
        <button className="nav-btn" onClick={() => logoutEverywhere().catch((e) => setProblem(authMessage(e.message)))}>
          すべての端末をログアウト
        </button>
        {problem && <span className="err">{problem}</span>}
      </div>
    </details>
  );
}
