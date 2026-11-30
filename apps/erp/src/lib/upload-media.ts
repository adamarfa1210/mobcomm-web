export async function uploadMediaFile(
  file: File,
  folder: string,
  options: { aspectRatio16x9?: boolean } = {}
): Promise<string> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('folder', folder);
  if (options.aspectRatio16x9) {
    formData.append('aspectRatio16x9', 'true');
  }

  const res = await fetch('/api/media/upload', {
    method: 'POST',
    credentials: 'include',
    body: formData,
  });

  const data = (await res.json().catch(() => null)) as {
    media?: { publicUrl: string };
    message?: string;
  } | null;

  if (!res.ok || !data?.media?.publicUrl) {
    throw new Error(data?.message ?? 'Gagal mengunggah gambar ke server');
  }

  return data.media.publicUrl;
}
