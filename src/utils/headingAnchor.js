import { stegaClean, toPlainText } from 'next-sanity';
import slugify from 'slugify';

export function getHeadingAnchor(block) {
  const anchor = slugify(stegaClean(toPlainText(block)), { lower: true });

  // Preserve the published fragment for the corrected Spanish Proxmox heading.
  if (block._key === '5e5f62126512' && anchor === 'instalar-proxmox') {
    return 'instar-proxmox';
  }

  return anchor;
}
