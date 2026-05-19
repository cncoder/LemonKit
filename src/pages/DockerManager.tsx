import { useState, useEffect, useCallback } from "react";
import { useToastError } from "../components/Toast";
import { invoke } from "@tauri-apps/api/core";
import { GlassCard } from "../components/GlassCard";
import { GradientButton } from "../components/GradientButton";
import { RefreshCw, Square, Trash2, Layers, Container } from "lucide-react";

interface DockerContainer {
  id: string;
  image: string;
  name: string;
  state: string;
  status: string;
  ports: string;
}
interface DockerImage {
  id: string;
  repository: string;
  tag: string;
  size: string;
  created: string;
}
interface DockerSummary {
  available: boolean;
  error: string | null;
  containers: DockerContainer[];
  images: DockerImage[];
  disk_used_gb: number;
  reclaimable_gb: number;
}

export function DockerManager() {
  const [data, setData] = useState<DockerSummary | null>(null);
  const toastError = useToastError();
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const scan = useCallback(async () => {
    setLoading(true);
    try {
      const result = await invoke<DockerSummary>("scan_docker");
      setData(result);
    } catch (e) {
      toastError("Docker 数据加载失败", e);
    }
    setLoading(false);
  }, []);

  useEffect(() => { scan(); }, [scan]);

  const action = async (cmd: string, id: string, confirmMsg?: string) => {
    if (confirmMsg && !confirm(confirmMsg)) return;
    setBusy(true);
    try {
      const msg = await invoke<string>(cmd, { id });
      console.log(msg);
      await scan();
    } catch (e) {
      alert(`失败: ${e}`);
    }
    setBusy(false);
  };

  const prune = async () => {
    if (!confirm("将运行 docker system prune -f，清理停止的容器、未使用的网络和悬空镜像？")) return;
    setBusy(true);
    try {
      const msg = await invoke<string>("docker_prune");
      alert(msg);
      await scan();
    } catch (e) {
      alert(`失败: ${e}`);
    }
    setBusy(false);
  };

  if (!data) {
    return <div className="p-6 text-gray-500">扫描中...</div>;
  }

  if (!data.available) {
    return (
      <div className="p-6">
        <GlassCard>
          <div className="text-center py-8 text-gray-500">
            {data.error || "Docker 不可用"}
          </div>
        </GlassCard>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Docker</h1>
          <p className="text-sm text-gray-500">
            占用 {data.disk_used_gb.toFixed(2)} GB · 可回收 {data.reclaimable_gb.toFixed(2)} GB
          </p>
        </div>
        <div className="flex gap-2">
          {data.reclaimable_gb > 0 && (
            <button
              onClick={prune}
              disabled={busy}
              className="text-sm px-3 py-1.5 rounded bg-amber-500 text-white hover:bg-amber-600 flex items-center gap-1"
            >
              <Trash2 size={14} /> 清理 ({data.reclaimable_gb.toFixed(1)}GB)
            </button>
          )}
          <GradientButton onClick={scan} disabled={loading}>
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> 刷新
          </GradientButton>
        </div>
      </div>

      <section>
        <h2 className="text-sm font-semibold text-gray-600 mb-2 flex items-center gap-2">
          <Container size={14} /> 容器（{data.containers.length}）
        </h2>
        <div className="space-y-2">
          {data.containers.map((c) => (
            <GlassCard key={c.id}>
              <div className="flex items-center justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm">{c.name}</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${
                      c.state === "running" ? "bg-emerald-100 text-emerald-700" :
                      c.state === "exited" ? "bg-gray-100 text-gray-600" :
                      "bg-amber-100 text-amber-700"
                    }`}>{c.state}</span>
                  </div>
                  <div className="text-xs text-gray-500 mt-0.5 truncate">
                    {c.image} · {c.status}
                  </div>
                  {c.ports && <div className="text-[11px] text-gray-400 font-mono mt-0.5">{c.ports}</div>}
                </div>
                <div className="flex gap-1.5 shrink-0">
                  {c.state === "running" && (
                    <button
                      onClick={() => action("docker_stop_container", c.id)}
                      disabled={busy}
                      className="text-xs px-2 py-1 rounded bg-gray-500 text-white hover:bg-gray-600"
                    >
                      <Square size={12} />
                    </button>
                  )}
                  <button
                    onClick={() => action("docker_remove_container", c.id, `删除容器 ${c.name}？`)}
                    disabled={busy}
                    className="text-xs px-2 py-1 rounded bg-red-500 text-white hover:bg-red-600"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            </GlassCard>
          ))}
          {data.containers.length === 0 && (
            <div className="text-sm text-gray-400 text-center py-4">无容器</div>
          )}
        </div>
      </section>

      <section>
        <h2 className="text-sm font-semibold text-gray-600 mb-2 flex items-center gap-2">
          <Layers size={14} /> 镜像（{data.images.length}）
        </h2>
        <div className="space-y-1.5">
          {data.images.map((img) => (
            <GlassCard key={img.id} className="py-2">
              <div className="flex items-center justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="text-sm truncate">
                    <span className="font-mono">{img.repository}:{img.tag}</span>
                  </div>
                  <div className="text-xs text-gray-500">{img.size} · {img.created}</div>
                </div>
                <button
                  onClick={() => action("docker_remove_image", img.id, `删除镜像 ${img.repository}:${img.tag}？`)}
                  disabled={busy}
                  className="text-xs px-2 py-1 rounded bg-red-500 text-white hover:bg-red-600 shrink-0"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </GlassCard>
          ))}
        </div>
      </section>
    </div>
  );
}
