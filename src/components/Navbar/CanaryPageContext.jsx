"use client";

import { createContext, useContext, useLayoutEffect, useMemo, useState } from "react";
import { usePathname } from "@/i18n/navigation";
import { decodePath } from "@/i18n/decodePath";

const CanaryPageContext = createContext({});

export function CanaryPageProvider({ children }) {
  const [page, setPage] = useState(null);
  const value = useMemo(() => ({ page, setPage }), [page]);

  return <CanaryPageContext.Provider value={value}>{children}</CanaryPageContext.Provider>;
}

export function CanaryPageRegistration({ pathname, context }) {
  const { setPage } = useContext(CanaryPageContext);

  useLayoutEffect(() => {
    const page = { pathname, context };
    setPage(page);
    return () => setPage((current) => current === page ? null : current);
  }, [context, pathname, setPage]);

  return null;
}

export function useCanaryPage() {
  const { page } = useContext(CanaryPageContext);
  const pathname = usePathname();

  return page && page.pathname === decodePath(pathname)
    ? { ...page.context, pathname: page.pathname }
    : null;
}
