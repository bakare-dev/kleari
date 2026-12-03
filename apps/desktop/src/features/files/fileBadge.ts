export type FileBadge = "Installer" | "Disk image" | "Archive";

const byExtension: Readonly<Record<string, FileBadge>> = {
  pkg: "Installer",
  dmg: "Disk image",
  iso: "Disk image",
  zip: "Archive",
  tar: "Archive",
  gz: "Archive",
  tgz: "Archive",
  "7z": "Archive",
  rar: "Archive",
  xz: "Archive",
};

/** A badge for installers, disk images and archives, from the file's extension alone. */
export function fileBadge(name: string): FileBadge | null {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) {
    return null;
  }
  return byExtension[name.slice(dot + 1).toLowerCase()] ?? null;
}
