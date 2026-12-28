// User-supplied chat parts may only reference the public image upload store.
export function isUploadedImage(value: string, owner?: string) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^[a-z0-9-]+\.public\.blob\.vercel-storage\.com$/i.test(url.hostname) &&
      (!owner || url.pathname.startsWith(`/${owner}/`))
    );
  } catch {
    return false;
  }
}
