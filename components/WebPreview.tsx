import React, { useEffect, useState } from 'react';

const WebPreview: React.FC<{ code: string }> = ({ code }) => {
  // Wait for a pause in typing, so half-written scripts don't run on every key.
  const [settledCode, setSettledCode] = useState(code);
  useEffect(() => {
    const timer = setTimeout(() => setSettledCode(code), 400);
    return () => clearTimeout(timer);
  }, [code]);

  // Never add allow-same-origin: the page being previewed could then read this
  // site's storage, including the visitor's Gemini API key.
  return (
    <iframe
      srcDoc={settledCode}
      title="Preview"
      className="w-full h-full border-none bg-white rounded-lg"
      sandbox="allow-scripts allow-modals allow-forms allow-popups"
    />
  );
};

export default WebPreview;
