/**
 * Initialize drag & drop, click-to-upload, keyboard activation, and Ctrl+V paste.
 * @param {{ dropzoneEl: HTMLElement, fileInputEl: HTMLInputElement, onFiles: (files: File[]) => void, onRemoteUrl?: (url: string) => void }} params
 */
export function initDropzone({ dropzoneEl, fileInputEl, onFiles, onRemoteUrl }) {
  const handleFileList = (fileList) => {
    if (!fileList || fileList.length === 0) return;
    onFiles(Array.from(fileList));
  };

  dropzoneEl.addEventListener('click', (e) => {
    if (e.target === fileInputEl) return;
    fileInputEl.click();
  });

  dropzoneEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInputEl.click();
    }
  });

  fileInputEl.addEventListener('change', () => {
    handleFileList(fileInputEl.files);
    fileInputEl.value = '';
  });

  dropzoneEl.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzoneEl.classList.add('is-dragover');
  });

  dropzoneEl.addEventListener('dragleave', (e) => {
    if (!dropzoneEl.contains(e.relatedTarget)) {
      dropzoneEl.classList.remove('is-dragover');
    }
  });

  dropzoneEl.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzoneEl.classList.remove('is-dragover');
    if (e.dataTransfer?.files?.length) {
      handleFileList(e.dataTransfer.files);
    } else {
      const url = e.dataTransfer?.getData('text/uri-list').split(/\r?\n/).find((line) => /^https?:\/\//i.test(line));
      if (url) onRemoteUrl?.(url);
    }
  });

  // Global clipboard paste (Ctrl+V / Cmd+V)
  window.addEventListener('paste', (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files = [];
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      onFiles(files);
    }
  });
}
