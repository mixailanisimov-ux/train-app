export function downloadFile(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  try {
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function shareFile(
  filename: string,
  content: string,
  notify?: (message: string) => void,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([content], filename, { type: 'text/plain' });
  let message = 'Файл скачан';
  try {
    if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: filename });
      notify?.('Файл передан');
      return 'shared';
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return 'cancelled';
    message = 'Не удалось открыть меню «Поделиться» — файл скачан';
  }
  downloadFile(filename, file);
  notify?.(message);
  return 'downloaded';
}
