import { useLayoutEffect, useMemo, useState } from "react";
import { api, type Asset, type Detail } from "./data";
import type { Citation } from "./evidence-workbench";
import { verifySnapshots } from "./report-model.mjs";

export function downloadSnapshot(content: string, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useSnapshotCheck(base: string, current: unknown) {
  const context = useMemo(() => ({ current: true }), [base, current]);
  const [validation, setValidation] = useState<{
    token: typeof context;
    busy: boolean;
    error: string;
  }>();
  useLayoutEffect(() => {
    context.current = true;
    return () => {
      context.current = false;
    };
  }, [context]);

  async function check(
    records: Asset[],
    citations: Citation[],
    done: () => void,
  ) {
    const token = context;
    setValidation({ token, busy: true, error: "" });
    try {
      // Even an analyst-only report requires a current workspace membership.
      const me = await api<{ workspaces: { id: string; role: string }[] }>(
        "/api/me",
      );
      if (
        !me.workspaces.some(
          (w) =>
            base === "/api/v1/workspaces/" + w.id &&
            ["viewer", "editor", "reviewer"].includes(w.role),
        )
      ) {
        throw Error("Workspace access is unavailable.");
      }
      const load = (id: string) =>
        api<Detail>(base + "/assets/" + encodeURIComponent(id));
      await verifySnapshots(records, load);
      await verifySnapshots(citations, load);
      if (token.current) {
        done();
        setValidation({ token, busy: false, error: "" });
      }
    } catch (error) {
      if (token.current)
        setValidation({
          token,
          busy: false,
          error:
            error instanceof Error ? error.message : "Source check failed.",
        });
    }
  }
  return {
    check,
    busy: validation?.token === context && validation.busy,
    error: validation?.token === context ? validation.error : "",
  };
}
