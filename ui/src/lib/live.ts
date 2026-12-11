import { useCallback, useEffect, useRef, useState } from "react";
import { LiveSession, type DeploymentFile, type LiveSnapshot } from "./chain.js";
import type { TxStage } from "../components/Bits.js";

export type LiveCtx = {
  walletSession: string;
  deployment: DeploymentFile;
  session: LiveSession;
  snapshot: LiveSnapshot;
  error: string | null;
  writing: boolean;
  isCurrent: () => boolean;
  canSubmit: () => boolean;
  startWrite: () => (() => void) | null;
  refresh: () => Promise<LiveSnapshot | null>;
};

type Connection = {
  id: number;
  session?: LiveSession;
  walletSession?: string;
  read?: Promise<LiveSnapshot | null>;
  writable?: boolean;
  writing?: boolean;
};

const idle = { session: null, ctx: null, error: null, connecting: false };

export function useLive(deployment: DeploymentFile | null) {
  const [state, setState] = useState<{
    session: LiveSession | null;
    ctx: LiveCtx | null;
    error: string | null;
    connecting: boolean;
  }>(idle);
  const current = useRef<Connection | null>(null);
  const nextConnection = useRef(0);

  const read = useCallback((connection: Connection, fresh = false) => {
    const session = connection.session;
    const isCurrent = () => current.current === connection;
    if (!session || !isCurrent()) return Promise.resolve(null);
    if (!fresh && connection.read) return connection.read;

    // Polls and retries share an outstanding read. After transaction inclusion,
    // queue a fresh one so an older request cannot serve as readback.
    const result = (connection.read ?? Promise.resolve(null)).then(async () => {
      if (!isCurrent()) return null;
      try {
        const snapshot = await session.snapshot();
        if (!isCurrent()) return null;
        const walletSession = `${connection.id}:${snapshot.networkId}:${snapshot.address}`;
        if (connection.walletSession !== walletSession) connection.writing = false;
        connection.walletSession = walletSession;
        const isCurrentWallet = () => isCurrent() && connection.walletSession === walletSession;
        const canSubmit = () => isCurrentWallet() && Boolean(connection.writable);
        connection.writable = snapshot.networkId === (session.deployment.network === "mainnet" ? 1 : 0);
        const ctx: LiveCtx = {
          walletSession,
          deployment: session.deployment,
          session,
          snapshot,
          error: null,
          writing: Boolean(connection.writing),
          isCurrent: isCurrentWallet,
          canSubmit,
          startWrite: () => {
            if (!canSubmit() || connection.writing) return null;
            const setWriting = (writing: boolean) => {
              if (!isCurrentWallet()) return;
              connection.writing = writing;
              setState((previous) => previous.ctx?.walletSession === walletSession
                ? { ...previous, ctx: { ...previous.ctx, writing } }
                : previous);
            };
            setWriting(true);
            return () => setWriting(false);
          },
          refresh: () => isCurrentWallet() ? read(connection, true) : Promise.resolve(null),
        };
        setState({ session, ctx, error: null, connecting: false });
        return snapshot;
      } catch (cause) {
        if (!isCurrent()) return null;
        connection.writable = false;
        const error = errorMessage(cause);
        setState((previous) => ({
          ...previous,
          error,
          ctx: previous.ctx ? { ...previous.ctx, error } : null,
        }));
        return null;
      }
    });
    connection.read = result;
    void result.then(() => {
      if (connection.read === result) connection.read = undefined;
    });
    return result;
  }, []);

  const connect = async (name: string) => {
    if (!deployment) return;
    const connection: Connection = { id: ++nextConnection.current };
    current.current = connection;
    setState({ ...idle, connecting: true });
    try {
      const session = await LiveSession.connect(name, deployment);
      if (current.current !== connection) return;
      connection.session = session;
      setState({ ...idle, session });
      void read(connection);
    } catch (cause) {
      if (current.current === connection) setState({ ...idle, error: errorMessage(cause) });
    }
  };

  const clear = () => {
    current.current = null;
    setState(idle);
  };

  const refresh = useCallback(() => {
    if (current.current) void read(current.current);
  }, [read]);

  useEffect(() => {
    if (!state.session) return;
    const id = window.setInterval(refresh, 15_000);
    return () => window.clearInterval(id);
  }, [refresh, state.session]);

  return { ...state, connect, clear, refresh };
}

type Readback = (snapshot: LiveSnapshot) => string | undefined;

type LiveTransaction = {
  title: string;
  network: string;
  stage: TxStage;
  hash?: string;
  error?: string;
  statusText?: string;
  readback?: Readback;
};

export function useLiveTransaction(live: LiveCtx | null) {
  const [tx, setTx] = useState<LiveTransaction | null>(null);

  // An indexer can report inclusion before the Settings output is readable.
  // A later successful poll can complete the open result without resubmitting.
  useEffect(() => {
    if (!tx?.readback || !live || live.error || !live.isCurrent()) return;
    const statusText = tx.readback(live.snapshot);
    if (statusText) setTx((previous) => previous === tx
      ? { ...tx, stage: "success", statusText, readback: undefined }
      : previous);
  }, [live, tx]);

  const run = async (
    title: string,
    submit: (canSubmit: () => boolean) => Promise<{ hash: string; readback?: Readback }>,
    submittedText?: string,
  ) => {
    const finish = live?.startWrite();
    if (!live || !finish) return;
    const network = live.deployment.network;
    setTx({ title, network, stage: "building" });
    const update = (patch: Partial<LiveTransaction>) => {
      if (live.isCurrent()) setTx((previous) => previous ? { ...previous, ...patch } : null);
    };

    try {
      const { hash, readback } = await submit(live.canSubmit);
      if (!live.isCurrent()) return;
      update({ stage: "submitted", hash, statusText: submittedText });
      const inclusion = await live.session.waitForInclusion(hash, live.isCurrent);
      if (!inclusion || !live.isCurrent()) return;
      if (inclusion === "invalid") {
        update({ stage: "error", error: "The transaction was included but failed on chain." });
        await live.refresh();
        return;
      }

      const includedText = network === "preprod" ? "Included on Cardano Preprod"
        : network === "preview" ? "Included on Cardano Preview"
        : network === "mainnet" ? "Included on Cardano Mainnet"
        : "Included on chain";
      update(readback
        ? { statusText: `${includedText} · awaiting Settings readback` }
        : { stage: "success", statusText: includedText });
      const snapshot = await live.refresh();
      if (readback) {
        const statusText = snapshot && readback(snapshot);
        update(statusText ? { stage: "success", statusText } : { readback });
      }
    } catch (cause) {
      update({ stage: "error", error: errorMessage(cause) });
    } finally {
      finish();
    }
  };

  return {
    tx,
    run,
    close: () => setTx(null),
    disabled: Boolean(live && (live.writing || !live.canSubmit())),
  };
}

export function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
