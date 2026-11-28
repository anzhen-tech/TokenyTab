import { type SyntheticEvent, useState } from "react";
import type { SiteTool } from "../../shared/sitetools/types";
import { faviconUrl } from "../../shared/nav";
import { genericFaviconSignature, signature } from "../nav/SiteIcon";

/** `.site-sm` tile for a website tool: the domain's favicon, or the tool's coloured letter tile when there is none. */
export function ToolIcon({ tool }: { tool: Pick<SiteTool, "domain" | "icon" | "color" | "site"> }) {
	const [state, setState] = useState<"loading" | "favicon" | "letter">(tool.domain ? "loading" : "letter");
	const letter = tool.icon || [...(tool.site || tool.domain || "?")][0].toUpperCase();

	const onLoad = (e: SyntheticEvent<HTMLImageElement>) => {
		const img = e.currentTarget;
		if (!img.naturalWidth) return setState("letter");
		const sig = signature(img);
		void genericFaviconSignature().then((generic) => setState(generic && sig === generic ? "letter" : "favicon"));
	};

	return (
		<span className={`site-sm${state === "favicon" ? " fav" : ""}`} style={state === "favicon" ? undefined : { background: tool.color, fontSize: letter.length > 2 ? 9 : undefined }}>
			{state === "letter" && letter}
			{state !== "letter" && (
				<img src={faviconUrl(`https://${tool.domain}/`, 64)} alt="" draggable={false} hidden={state === "loading"} onLoad={onLoad} onError={() => setState("letter")} />
			)}
		</span>
	);
}
