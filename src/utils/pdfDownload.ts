import type {AprRecord} from '../types/apr';
import {apiUrl} from './api';

function buildPdfFilename(record: Pick<AprRecord, 'id' | 'executorNome' | 'dataAbertura' | 'aberturaEm'>): string {
  const safeTech = (record.executorNome || 'Tecnico')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  const rawDate = (record.dataAbertura || record.aberturaEm || '').split(',')[0].split(' ')[0] || '';
  const safeDate = rawDate.replace(/\//g, '-').replace(/[^0-9-]/g, '');
  const parts = ['APR', record.id, safeTech, safeDate].filter(Boolean);
  return `${parts.join('_')}.pdf`;
}

export async function downloadAprPdfCopy(
  record: Pick<AprRecord, 'id' | 'executorNome' | 'dataAbertura' | 'aberturaEm'>,
): Promise<boolean> {
  try {
    const response = await fetch(apiUrl(`/api/aprs/${encodeURIComponent(record.id)}/pdf`), {
      method: 'GET',
      cache: 'no-store',
    });
    if (!response.ok) return false;
    const blob = await response.blob();
    if (blob.size === 0) return false;

    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = buildPdfFilename(record);
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    window.setTimeout(() => {
      URL.revokeObjectURL(blobUrl);
    }, 3000);
    return true;
  } catch {
    return false;
  }
}
