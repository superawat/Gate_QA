import React, { createContext, useContext, useEffect, useMemo, useState } from "react";

const MathRuntimeContext = createContext({ mathModule: null });

const rawBaseUrl = import.meta.env.BASE_URL || "/";
const normalizedBaseUrl = rawBaseUrl.endsWith("/") ? rawBaseUrl : `${rawBaseUrl}/`;

export const MATHJAX_SRC = `${normalizedBaseUrl}mathjax/tex-mml-chtml.js`;
export const MATHJAX_FONT_URL = `${normalizedBaseUrl}mathjax/output/chtml/fonts/woff-v2`;

const MATHJAX_CONFIG = {
  tex: {
    inlineMath: [
      ["$", "$"],
      ["\\(", "\\)"],
    ],
    processEscapes: true,
  },
  options: {
    // Prevent MathJax 3 from re-typesetting <math> inside <mjx-assistive-mml>
    // when typesetClear() + typesetPromise() runs across React re-renders.
    skipHtmlTags: [
      "script",
      "noscript",
      "style",
      "textarea",
      "pre",
      "code",
      "annotation",
      "annotation-xml",
      "mjx-container",
      "mjx-assistive-mml",
    ],
  },
  chtml: {
    fontURL: MATHJAX_FONT_URL,
  },
  svg: {
    fontCache: "global",
    linebreaks: { automatic: true },
  },
};

let cachedMathModule = null;
let mathModulePromise = null;

function ensureMathJaxConfig() {
  if (typeof window === "undefined") {
    return;
  }

  window.MathJax = {
    ...(window.MathJax || {}),
    ...MATHJAX_CONFIG,
    tex: {
      ...(window.MathJax?.tex || {}),
      ...MATHJAX_CONFIG.tex,
    },
    options: {
      ...(window.MathJax?.options || {}),
      ...MATHJAX_CONFIG.options,
    },
    svg: {
      ...(window.MathJax?.svg || {}),
      ...MATHJAX_CONFIG.svg,
    },
  };
}

async function loadMathModule() {
  if (cachedMathModule) {
    return cachedMathModule;
  }

  if (!mathModulePromise) {
    ensureMathJaxConfig();
    mathModulePromise = import("better-react-mathjax").then((module) => {
      cachedMathModule = module;
      return module;
    });
  }

  return mathModulePromise;
}

export function preloadMathRuntime() {
  return loadMathModule().catch(() => null);
}

export function MathRuntimeProvider({ children }) {
  const [mathModule, setMathModule] = useState(() => cachedMathModule);

  useEffect(() => {
    let isActive = true;

    if (!mathModule) {
      void loadMathModule().then((module) => {
        if (isActive) {
          setMathModule(module);
        }
      }).catch(() => {
        if (isActive) {
          setMathModule(null);
        }
      });
    }

    return () => {
      isActive = false;
    };
  }, [mathModule]);

  const value = useMemo(() => ({ mathModule }), [mathModule]);

  if (mathModule?.MathJaxContext) {
    const { MathJaxContext } = mathModule;
    return (
      <MathRuntimeContext.Provider value={value}>
        <MathJaxContext config={MATHJAX_CONFIG} src={MATHJAX_SRC}>
          {children}
        </MathJaxContext>
      </MathRuntimeContext.Provider>
    );
  }

  return (
    <MathRuntimeContext.Provider value={value}>
      {children}
    </MathRuntimeContext.Provider>
  );
}

export function MathContent({
  as: FallbackTag = "div",
  children,
  className,
  dynamic = true,
  ...rest
}) {
  const { mathModule } = useContext(MathRuntimeContext);

  if (mathModule?.MathJax) {
    const { MathJax } = mathModule;
    return (
      <MathJax dynamic={dynamic} className={className} {...rest}>
        {children}
      </MathJax>
    );
  }

  return (
    <FallbackTag className={className} {...rest}>
      {children}
    </FallbackTag>
  );
}
