export type ProjectDialect = "static-rest" | "lwip-httpd-ssi-cgi";

export type WebAsset = {
  id: string;
  path: string;
  mime: string;
  bytes: Uint8Array;
};

export type ImportSourceFile = {
  relativePath: string;
  name: string;
  type: string;
  size: number;
  lastModified: number;
  bytes: Uint8Array;
};

export type SsiBinding = {
  tag: string;
  assetPath: string;
};

export type CgiAction = {
  path: string;
  parameter: string;
  value: string;
  rawUrl: string;
  assetPath: string;
};

export type ImportDiagnostic = {
  severity: "info" | "warning" | "error";
  code: string;
  message: string;
};

export type ImportedProject = {
  dialect: ProjectDialect;
  sourceRoot: string;
  webRoot: string;
  entryPath: string | null;
  assets: WebAsset[];
  excludedPaths: string[];
  ssiBindings: SsiBinding[];
  cgiActions: CgiAction[];
  detectedBoard: "nucleo-f756zg" | null;
  diagnostics: ImportDiagnostic[];
};

export type ImportProjectOptions = {
  requireEntry?: boolean;
};

const decoder = new TextDecoder("utf-8", { fatal: false });

const ENTRY_FILE_PATTERN = /^index\.(?:html?|shtml?|ssi)$/i;
const SSI_ENTRY_PATTERN = /^index\.(?:shtml?|ssi)$/i;

function splitSafePath(input: string) {
  const cleaned = input.replaceAll("\\", "/").replace(/^\/+/, "").replace(/^\.\//, "");
  const segments = cleaned.split("/").filter((segment) => segment && segment !== ".");
  const invalid = segments.some((segment) => {
    if (segment === "..") return true;
    return Array.from(segment).some((character) => {
      const code = character.charCodeAt(0);
      return code < 0x20 || code === 0x7f;
    });
  });
  if (invalid || !segments.length) {
    throw new Error("Güvenli olmayan veya boş dosya yolu kullanılamaz.");
  }
  return segments;
}

function stripSelectionRoot(paths: string[][]) {
  if (!paths.length || paths.some((segments) => segments.length < 2)) return paths;
  const root = paths[0][0].toLocaleLowerCase("en-US");
  if (!paths.every((segments) => segments[0].toLocaleLowerCase("en-US") === root)) {
    return paths;
  }
  return paths.map((segments) => segments.slice(1));
}

function toUrlPath(segments: string[]) {
  return `/${segments.map((segment) => encodeURIComponent(segment)).join("/")}`;
}

function pathDirectory(path: string) {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? "" : path.slice(0, slash);
}

function pathBase(path: string) {
  return path.slice(path.lastIndexOf("/") + 1);
}

function isInsideRoot(path: string, root: string) {
  if (!root) return true;
  const lowerPath = path.toLocaleLowerCase("en-US");
  const lowerRoot = root.toLocaleLowerCase("en-US");
  return lowerPath === lowerRoot || lowerPath.startsWith(`${lowerRoot}/`);
}

function relativeToRoot(path: string, root: string) {
  if (!root) return path;
  return path.slice(root.length).replace(/^\//, "");
}

function isDevelopmentOnlyFile(path: string) {
  const normalized = path.toLocaleLowerCase("en-US");
  const segments = normalized.split("/");
  if (segments.some((segment) => [".git", ".next", "node_modules", "tests", "test"].includes(segment))) {
    return true;
  }
  const name = pathBase(normalized);
  if (/\.(?:c|cc|cpp|cxx|h|hh|hpp|ino|s|asm|ps1|py|pl|sh|bat|cmd|ts|tsx|jsx)$/i.test(name)) {
    return true;
  }
  return /^(?:package(?:-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|tsconfig(?:\..+)?\.json|next\.config\..+|vite\.config\..+|eslint\.config\..+|postcss\.config\..+|readme(?:\..+)?)$/i.test(name);
}

function isTextLike(path: string, mime: string) {
  return (
    mime.startsWith("text/") ||
    mime.includes("javascript") ||
    mime.includes("json") ||
    /\.(?:html?|shtml?|ssi|css|m?js|json|xml|txt)$/i.test(path)
  );
}

export function mimeForPath(path: string) {
  const extension = path.split(".").pop()?.toLowerCase() ?? "";
  const types: Record<string, string> = {
    html: "text/html; charset=utf-8",
    htm: "text/html; charset=utf-8",
    shtml: "text/html; charset=utf-8",
    shtm: "text/html; charset=utf-8",
    ssi: "text/html; charset=utf-8",
    css: "text/css; charset=utf-8",
    js: "text/javascript; charset=utf-8",
    mjs: "text/javascript; charset=utf-8",
    json: "application/json; charset=utf-8",
    svg: "image/svg+xml",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    avif: "image/avif",
    bmp: "image/bmp",
    ico: "image/x-icon",
    woff: "font/woff",
    woff2: "font/woff2",
    ttf: "font/ttf",
    otf: "font/otf",
    txt: "text/plain; charset=utf-8",
    csv: "text/csv; charset=utf-8",
    xml: "application/xml; charset=utf-8",
    pdf: "application/pdf",
    wasm: "application/wasm",
    gz: "application/gzip",
  };
  return types[extension] ?? "application/octet-stream";
}

export function safeMime(fileType: string, path: string) {
  if (/\.(?:shtml?|ssi)$/i.test(path)) return "text/html; charset=utf-8";
  return fileType && /^[\x20-\x7e]+$/.test(fileType) && !/["\\]/.test(fileType)
    ? fileType
    : mimeForPath(path);
}

function entryPriority(path: string) {
  const directory = pathDirectory(path).toLocaleLowerCase("en-US");
  const base = pathBase(path).toLocaleLowerCase("en-US");
  const directoryScore = directory === "" ? 0 : directory === "fs" ? 1 : ["www", "web", "public", "dist", "build"].includes(directory) ? 2 : 3;
  const directoryDepth = directory ? directory.split("/").length : 0;
  const extensionScore = base === "index.html" ? 0 : base === "index.htm" ? 1 : 2;
  return directoryScore * 10_000 + directoryDepth * 100 + extensionScore;
}

function discoverSsiBindings(assets: WebAsset[]) {
  const discovered = new Map<string, SsiBinding>();
  for (const asset of assets) {
    if (!isTextLike(asset.path, asset.mime)) continue;
    const source = decoder.decode(asset.bytes);
    const pattern = /<!--\s*#([a-zA-Z0-9_.-]{1,64})\s*-->|\/\*\s*#([a-zA-Z0-9_.-]{1,64})\s*\*\//g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(source))) {
      const tag = match[1] ?? match[2];
      if (!discovered.has(tag)) discovered.set(tag, { tag, assetPath: asset.path });
    }
  }
  return [...discovered.values()].sort((a, b) => a.tag.localeCompare(b.tag));
}

function decodeHtmlUrl(value: string) {
  return value.replace(/&amp;/gi, "&").replace(/&#38;/g, "&");
}

function attributeValue(tag: string, name: string) {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:(["'])(.*?)\\1|([^\\s>]+))`, "i");
  const match = pattern.exec(tag);
  return match?.[2] ?? match?.[3] ?? "";
}

function discoverHtmlCgiUrls(source: string) {
  const urls = new Set<string>();
  const pattern = /\b(?:href|action|formaction)\s*=\s*(?:(["'])([^"']*?\.cgi(?:\?[^"']*)?)\1|([^\s"'`=<>]*?\.cgi(?:\?[^\s"'`<>]*)?))/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source))) {
    const value = (match[2] ?? match[3] ?? "").trim();
    if (value) urls.add(value);
  }
  return urls;
}

function discoverJavaScriptCgiUrls(source: string) {
  const urls = new Set<string>();
  const patterns = [
    /\bfetch\s*\(\s*(["'`])([^"'`\r\n]*?\.cgi(?:\?[^"'`\r\n]*)?)\1/gi,
    /\.open\s*\(\s*(["'`])(?:GET|POST|PUT|PATCH|DELETE)\1\s*,\s*(["'`])([^"'`\r\n]*?\.cgi(?:\?[^"'`\r\n]*)?)\2/gi,
  ];
  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(source))) {
      const value = (match[3] ?? match[2] ?? "").trim();
      if (value) urls.add(value);
    }
  }
  return urls;
}

function isHtmlAsset(asset: WebAsset) {
  return asset.mime.startsWith("text/html") || /\.(?:html?|shtml?|ssi)$/i.test(asset.path);
}

function isJavaScriptAsset(asset: WebAsset) {
  return asset.mime.includes("javascript") || /\.m?js$/i.test(asset.path);
}

function scriptDocumentBases(assets: WebAsset[]) {
  const bases = new Map<string, Set<string>>();
  for (const asset of assets) {
    if (!isHtmlAsset(asset)) continue;
    const tags = decoder.decode(asset.bytes).match(/<script\b[^>]*>/gi) ?? [];
    for (const tag of tags) {
      const source = attributeValue(tag, "src");
      if (!source) continue;
      try {
        const parsed = new URL(source, new URL(asset.path, "http://webfs.local/"));
        if (parsed.origin !== "http://webfs.local") continue;
        const documents = bases.get(parsed.pathname) ?? new Set<string>();
        documents.add(asset.path);
        bases.set(parsed.pathname, documents);
      } catch {
        // Invalid script URLs are ignored; the browser could not load them either.
      }
    }
  }
  return bases;
}

function discoverCgiActions(assets: WebAsset[]) {
  const discovered = new Map<string, CgiAction>();
  const scriptBases = scriptDocumentBases(assets);
  const primaryEntry = findEntryPath(assets) ?? "/index.html";
  const addAction = (asset: WebAsset, discoveredUrl: string, basePath: string) => {
    const rawUrl = decodeHtmlUrl(discoveredUrl);
    let parsed: URL;
    try {
      parsed = new URL(rawUrl, new URL(basePath, "http://webfs.local/"));
    } catch {
      return;
    }
    if (parsed.origin !== "http://webfs.local") return;
    if (!parsed.pathname.toLowerCase().endsWith(".cgi")) return;
    const parameters = [...parsed.searchParams.entries()];
    if (!parameters.length) parameters.push(["", ""]);
    for (const [parameter, value] of parameters) {
      const action: CgiAction = {
        path: parsed.pathname,
        parameter,
        value,
        rawUrl,
        assetPath: asset.path,
      };
      const key = `${action.path}\u0000${parameter}\u0000${value}`;
      if (!discovered.has(key)) discovered.set(key, action);
    }
  };
  for (const asset of assets) {
    if (!isTextLike(asset.path, asset.mime)) continue;
    const source = decoder.decode(asset.bytes);
    if (isHtmlAsset(asset)) {
      for (const discoveredUrl of discoverHtmlCgiUrls(source)) addAction(asset, discoveredUrl, asset.path);
    }
    const bases = isJavaScriptAsset(asset)
      ? [...(scriptBases.get(asset.path) ?? new Set([primaryEntry]))]
      : [asset.path];
    for (const discoveredUrl of discoverJavaScriptCgiUrls(source)) {
      for (const basePath of bases) addAction(asset, discoveredUrl, basePath);
    }
  }
  return [...discovered.values()].sort((a, b) =>
    `${a.path}?${a.parameter}=${a.value}`.localeCompare(`${b.path}?${b.parameter}=${b.value}`),
  );
}

function hasUnsupportedCgiPost(assets: WebAsset[]) {
  for (const asset of assets) {
    if (!isTextLike(asset.path, asset.mime)) continue;
    const source = decoder.decode(asset.bytes);
    const formTags = source.match(/<form\b[^>]*>/gi) ?? [];
    if (formTags.some((tag) =>
      /\bmethod\s*=\s*(?:["']\s*post\s*["']|post\b)/i.test(tag) &&
      /\b(?:action|formaction)\s*=\s*(?:["'][^"']*\.cgi\b|[^\s>]*\.cgi\b)/i.test(tag),
    )) return true;
    const formBlocks = source.match(/<form\b[^>]*>[\s\S]*?<\/form\s*>/gi) ?? [];
    if (formBlocks.some((block) => {
      const openingTag = block.match(/^<form\b[^>]*>/i)?.[0] ?? "";
      return /^post$/i.test(attributeValue(openingTag, "method")) &&
        /\bformaction\s*=\s*(?:["'][^"']*\.cgi\b|[^\s>]*\.cgi\b)/i.test(block);
    })) return true;
    const formControls = source.match(/<(?:button|input)\b[^>]*>/gi) ?? [];
    if (formControls.some((control) =>
      /^post$/i.test(attributeValue(control, "formmethod")) &&
      /\.cgi(?:\?|$)/i.test(attributeValue(control, "formaction")),
    )) return true;
    if (/\bfetch\s*\(\s*(["'`])[^"'`\r\n]*\.cgi[^"'`\r\n]*\1\s*,\s*\{[\s\S]{0,512}?\bmethod\s*:\s*(["'`])POST\2/i.test(source)) {
      return true;
    }
    if (/\.open\s*\(\s*(["'])POST\1\s*,\s*(["'])[^"']*\.cgi[^"']*\2/i.test(source)) {
      return true;
    }
  }
  return false;
}

function joinedTextAssets(assets: WebAsset[]) {
  return assets
    .filter((asset) => isTextLike(asset.path, asset.mime))
    .map((asset) => decoder.decode(asset.bytes))
    .join("\n");
}

function hasNucleoF756Marker(assets: WebAsset[]) {
  return /NUCLEO[\s_-]*F756ZG/i.test(joinedTextAssets(assets));
}

function detectBoard(assets: WebAsset[], ssiBindings: SsiBinding[], cgiActions: CgiAction[]) {
  const source = joinedTextAssets(assets);
  const hasPins = ["PB0", "PB7", "PB14", "PC13"].every((pin) =>
    new RegExp(`\\b${pin}\\b`, "i").test(source),
  );
  const tags = new Set(ssiBindings.map((binding) => binding.tag));
  const expectedTags = ["count", "green", "blue", "red"];
  const commands = new Set(
    cgiActions
      .filter((action) => action.path === "/led.cgi" && action.parameter === "cmd")
      .map((action) => action.value),
  );
  const expectedCommands = [
    "green_on",
    "green_off",
    "blue_on",
    "blue_off",
    "red_on",
    "red_off",
    "all_on",
    "all_off",
  ];
  return /NUCLEO[\s_-]*F756ZG/i.test(source) &&
    hasPins &&
    expectedTags.every((tag) => tags.has(tag)) &&
    expectedCommands.every((command) => commands.has(command))
    ? "nucleo-f756zg" as const
    : null;
}

export function inspectWebAssets(assets: WebAsset[]) {
  const ssiBindings = discoverSsiBindings(assets);
  const cgiActions = discoverCgiActions(assets);
  return {
    ssiBindings,
    cgiActions,
    detectedBoard: detectBoard(assets, ssiBindings, cgiActions),
  };
}

export function findEntryPath(assets: WebAsset[]) {
  const candidates = assets
    .map((asset) => asset.path)
    .filter((path) => ENTRY_FILE_PATTERN.test(pathBase(path)))
    .sort((a, b) => entryPriority(a.replace(/^\//, "")) - entryPriority(b.replace(/^\//, "")) || a.localeCompare(b));
  return candidates[0] ?? null;
}

export function importEmbeddedProject(
  files: ImportSourceFile[],
  options: ImportProjectOptions = {},
): ImportedProject {
  const requireEntry = options.requireEntry ?? true;
  const diagnostics: ImportDiagnostic[] = [];
  const validFiles: Array<ImportSourceFile & { sourcePath: string }> = [];
  const pathSegments: string[][] = [];

  for (const file of files) {
    try {
      pathSegments.push(splitSafePath(file.relativePath || file.name));
      validFiles.push({ ...file, sourcePath: "" });
    } catch {
      diagnostics.push({
        severity: "error",
        code: "unsafe-path",
        message: `${file.name} güvenli olmayan dosya yolu nedeniyle alınmadı.`,
      });
    }
  }

  const stripped = stripSelectionRoot(pathSegments);
  for (let index = 0; index < validFiles.length; index += 1) {
    validFiles[index].sourcePath = stripped[index].join("/");
  }

  const entries = validFiles
    .filter((file) => ENTRY_FILE_PATTERN.test(pathBase(file.sourcePath)))
    .sort((a, b) => entryPriority(a.sourcePath) - entryPriority(b.sourcePath) || a.sourcePath.localeCompare(b.sourcePath));

  const chosenEntry = entries[0] ?? null;
  const webRoot = chosenEntry ? pathDirectory(chosenEntry.sourcePath) : "";
  const entryIsSsi = chosenEntry ? SSI_ENTRY_PATTERN.test(pathBase(chosenEntry.sourcePath)) : false;
  const legacyContext = validFiles.some((file) =>
    /^(?:fs|httpd|fsdata|httpd_structs)\.(?:c|h)$/i.test(pathBase(file.sourcePath)) ||
    /^generate_fsdata\.(?:ps1|py|pl)$/i.test(pathBase(file.sourcePath)),
  );
  const dialect: ProjectDialect = entryIsSsi || (legacyContext && webRoot.toLowerCase() === "fs")
    ? "lwip-httpd-ssi-cgi"
    : "static-rest";

  if (!chosenEntry && requireEntry) {
    diagnostics.push({
      severity: "error",
      code: "missing-entry",
      message: "index.html, index.shtml veya eşdeğer bir kök giriş dosyası bulunamadı.",
    });
  }

  const chosenPriority = chosenEntry ? entryPriority(chosenEntry.sourcePath) : null;
  const equallyPreferredEntries = chosenPriority === null
    ? []
    : entries.filter((entry) => entryPriority(entry.sourcePath) === chosenPriority);
  const entryRoots = new Set(
    equallyPreferredEntries.map((entry) => pathDirectory(entry.sourcePath).toLocaleLowerCase("en-US")),
  );
  if (requireEntry && entryRoots.size > 1) {
    diagnostics.push({
      severity: "error",
      code: "ambiguous-web-root",
      message: `Birden fazla web kökü bulundu (${[...entryRoots].map((root) => root || "/").join(", ")}). Yalnızca üretilecek web klasörünü seçin.`,
    });
  }

  const assetCandidates = validFiles.filter(
    (file) =>
      (!chosenEntry || isInsideRoot(file.sourcePath, webRoot)) &&
      !isDevelopmentOnlyFile(relativeToRoot(file.sourcePath, webRoot)),
  );
  const selectedSourcePaths = new Set(assetCandidates.map((file) => file.sourcePath));
  const excludedPaths = validFiles
    .filter((file) => !selectedSourcePaths.has(file.sourcePath))
    .map((file) => file.sourcePath)
    .sort((a, b) => a.localeCompare(b));

  const assets: WebAsset[] = [];
  const usedPaths = new Set<string>();
  for (const [index, file] of assetCandidates.entries()) {
    const relative = relativeToRoot(file.sourcePath, webRoot);
    if (!relative) continue;
    const path = toUrlPath(splitSafePath(relative));
    if (usedPaths.has(path)) {
      diagnostics.push({
        severity: "error",
        code: "duplicate-url-path",
        message: `${path} birden fazla dosya tarafından kullanılıyor.`,
      });
      continue;
    }
    usedPaths.add(path);
    assets.push({
      id: `${path}-${file.size}-${file.lastModified}-${index}`,
      path,
      mime: safeMime(file.type, path),
      bytes: file.bytes,
    });
  }

  assets.sort((a, b) => a.path.localeCompare(b.path));
  const entryPath = chosenEntry
    ? toUrlPath(splitSafePath(relativeToRoot(chosenEntry.sourcePath, webRoot)))
    : null;
  const ssiBindings = discoverSsiBindings(assets);
  const cgiActions = discoverCgiActions(assets);
  const detectedBoard = detectBoard(assets, ssiBindings, cgiActions);

  if (dialect === "lwip-httpd-ssi-cgi") {
    diagnostics.push({
      severity: "info",
      code: "lwip-project-detected",
      message: `lwIP HTTPD projesi algılandı; ${webRoot || "/"} web kökü olarak kullanılacak.`,
    });
    if (excludedPaths.some((path) => /(?:^|\/)fsdata\.c$/i.test(path))) {
      diagnostics.push({
        severity: "warning",
        code: "stale-fsdata-excluded",
        message: "Mevcut fsdata.c gömülmedi; güncel web dosyalarından yeniden üretilecek.",
      });
    }
    if (!ssiBindings.length && !cgiActions.length) {
      diagnostics.push({
        severity: "warning",
        code: "no-dynamic-bindings",
        message: "SSI etiketi veya CGI eylemi bulunmadı; yalnızca statik lwIP dosya sistemi üretilecek.",
      });
    }
    if (hasUnsupportedCgiPost(assets)) {
      diagnostics.push({
        severity: "warning",
        code: "cgi-post-not-supported",
        message: "lwIP'nin eski CGI tablosu yalnız GET sorgularını işler; bulunan POST .cgi çağrısı için projede özel POST callback'i yazılmalıdır.",
      });
    }
  }

  if (detectedBoard) {
    diagnostics.push({
      severity: "info",
      code: "board-detected",
      message: "NUCLEO-F756ZG kart işareti bulundu; güvenli kart portu pakete eklenecek.",
    });
  } else if (hasNucleoF756Marker(assets)) {
    diagnostics.push({
      severity: "warning",
      code: "incomplete-board-contract",
      message: "NUCLEO-F756ZG adı bulundu ancak pin veya SSI/CGI sözleşmesi eksik; GPIO sürmeyen genel kart hook'ları üretilecek.",
    });
  }

  return {
    dialect,
    sourceRoot: pathSegments.length && stripped.length && pathSegments[0].length > stripped[0].length
      ? pathSegments[0][0]
      : "",
    webRoot,
    entryPath,
    assets,
    excludedPaths,
    ssiBindings,
    cgiActions,
    detectedBoard,
    diagnostics,
  };
}

export function mergeWebAssets(current: WebAsset[], incoming: WebAsset[], replaceProject: boolean) {
  const assets = replaceProject ? [...incoming] : [...current];
  let replaced = 0;
  if (!replaceProject) {
    for (const asset of incoming) {
      const existingIndex = assets.findIndex((candidate) => candidate.path === asset.path);
      if (existingIndex >= 0) {
        assets[existingIndex] = asset;
        replaced += 1;
      } else {
        assets.push(asset);
      }
    }
  }
  assets.sort((a, b) => a.path.localeCompare(b.path));
  return { assets, replaced };
}

export function reconcileImportedProject(current: ImportedProject, assets: WebAsset[]) {
  const snapshot = importEmbeddedProject(
    assets.map((asset): ImportSourceFile => ({
      relativePath: asset.path,
      name: asset.path.split("/").pop() ?? asset.path,
      type: asset.mime,
      size: asset.bytes.length,
      lastModified: 0,
      bytes: asset.bytes,
    })),
  );
  const inspection = inspectWebAssets(assets);
  const preservedDiagnostics = current.diagnostics.filter(
    (diagnostic) => diagnostic.code === "stale-fsdata-excluded",
  );
  const diagnostics = [...preservedDiagnostics, ...snapshot.diagnostics].filter(
    (diagnostic, index, all) =>
      all.findIndex((candidate) =>
        candidate.code === diagnostic.code && candidate.message === diagnostic.message,
      ) === index,
  );
  return {
    ...current,
    dialect:
      current.dialect === "lwip-httpd-ssi-cgi" ||
      snapshot.dialect === "lwip-httpd-ssi-cgi" ||
      inspection.ssiBindings.length > 0 ||
      inspection.cgiActions.length > 0
        ? "lwip-httpd-ssi-cgi" as const
        : "static-rest" as const,
    entryPath: findEntryPath(assets),
    assets,
    ssiBindings: inspection.ssiBindings,
    cgiActions: inspection.cgiActions,
    detectedBoard: inspection.detectedBoard,
    diagnostics,
  };
}

export function hasBlockingImportDiagnostic(project: ImportedProject | null) {
  return project?.diagnostics.some((diagnostic) => diagnostic.severity === "error") ?? false;
}

export function projectImportSummary(project: ImportedProject) {
  if (project.dialect === "lwip-httpd-ssi-cgi") {
    return `lwIP HTTPD algılandı · ${project.assets.length} web dosyası · ${project.ssiBindings.length} SSI · ${project.cgiActions.length} CGI · ${project.excludedPaths.length} kaynak dosya dışarıda bırakıldı`;
  }
  return `${project.assets.length} web dosyası hazır${project.webRoot ? ` · kök ${project.webRoot}/` : ""}`;
}
