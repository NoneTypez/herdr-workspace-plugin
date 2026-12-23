// GitHub avatars for the Git tab. Logins come from one `gh api repos/<o>/<r>/commits?per_page=100`
// (commit email → login); pictures are cached in ~/.config/herdr-app/mods/rail/avatars/<login>.png.

export const AVATAR_DIR = "mods/rail/avatars"; // relative to Herdr's home (where AvatarImage looks)

export function loginsByEmail(apiCommits) {
  const out = {};
  for (const c of Array.isArray(apiCommits) ? apiCommits : []) {
    const email = c?.commit?.author?.email?.toLowerCase();
    const name = c?.commit?.author?.name;
    const login = c?.author?.login;
    if (!login) continue;
    if (email) out[email] = login;
    if (name) out[`name:${name}`] = login;
  }
  return out;
}

export const loginOf = (logins, email, name) => logins[email] ?? logins[`name:${name}`] ?? null;

export function initials(name) {
  const words = String(name ?? "").trim().split(/[\s._-]+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2)).toUpperCase();
}

// "git@github.com:acme-dev/acme-web.git" | "https://github.com/a/b(.git)" → "acme-dev/acme-web"
export function githubRepo(remote) {
  const m = String(remote ?? "").trim().match(/github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?$/);
  return m ? m[1] : null;
}

export const commitUrl = (repo, sha) => (repo ? `https://github.com/${repo}/commit/${sha}` : null);

export function ago(sec, nowSec) {
  const m = Math.max(0, Math.floor((nowSec - sec) / 60));
  if (m < 60) return `${m}m`;
  if (m < 2880) return `${Math.floor(m / 60)}h`; // up to 48 h, like the mockup («30ч»)
  return `${Math.floor(m / 1440)}d`;
}
