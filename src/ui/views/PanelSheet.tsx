import { useShell } from "../shell/context";
import { Icon, type IconName } from "../shell/Icon";
import { KnowledgeView } from "./KnowledgeView";
import { SettingsView } from "./SettingsView";
import { WorkspacesView } from "./WorkspacesView";
import "../overlays/panels.css";

type PanelView = "models" | "settings" | "knowledge" | "workspaces";

/** In tab order; the topbar's gear opens 设置. */
const PANELS: Record<PanelView, { title: string; icon: IconName }> = {
	settings: { title: "设置", icon: "settings" },
	models: { title: "模型", icon: "sparkles" },
	knowledge: { title: "知识库", icon: "book" },
	workspaces: { title: "工作区", icon: "briefcase" },
};

/** Centre sheet hosting 设置 / 知识库 / 工作区; a segmented switch in the header moves between them. */
export function PanelSheet({ view }: { view: PanelView }) {
	const { go } = useShell();
	return (
		<>
			<div className="backdrop" onClick={() => go("home")} />
			<section className={`sheet v-panel is-${view}`} role="dialog" aria-label={PANELS[view].title}>
				<div className="pn-top">
					<div className="seg pn-tabs" role="tablist">
						{(Object.keys(PANELS) as PanelView[]).map((v) => (
							<button key={v} type="button" role="tab" aria-selected={v === view} className={v === view ? "on" : ""} onClick={() => go(v)}>
								<Icon name={PANELS[v].icon} size="s" />
								{PANELS[v].title}
							</button>
						))}
					</div>
					<span className="grow" />
					<button type="button" className="ib" title="关闭" aria-label="关闭" onClick={() => go("home")}>
						<Icon name="x" size="l" />
					</button>
				</div>
				{view === "models" || view === "settings" ? (
					<div className="pn-body-flush">
						<SettingsView section={view} />
					</div>
				) : (
					<div className="sheet-body">
						{view === "knowledge" && <KnowledgeView />}
						{view === "workspaces" && <WorkspacesView />}
					</div>
				)}
			</section>
		</>
	);
}
