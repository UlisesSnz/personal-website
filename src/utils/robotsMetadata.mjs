export function buildRobotsMetadata({ isPreview, index = true }) {
  if (isPreview) {
    return { index: false, follow: false, googleBot: { index: false, follow: false } };
  }

  return {
    index,
    follow: true,
    googleBot: {
      index,
      follow: true,
      noimageindex: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  };
}
