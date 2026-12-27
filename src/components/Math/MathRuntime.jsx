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
  startup: {
    // All math blocks are rendered inside <MathContent> / <MathJax> components.
    // Disabling global startup typesetting prevents racing with React mounts (CI flake: 4 -> 8 mjx-containers).
    typeset: false,
    ready() {
      const mj = typeof window !== "undefined" ? window.MathJax : null;
      if (!mj?.startup?.defaultReady) {
        return;
      }
      mj.startup.defaultReady();
      // MathJax 3.2.2 FindMathML ignores options.skipHtmlTags and matches <math>
      // inside <mjx-assistive-mml>, causing nested/duplicate mjx-container trees (4 -> 8 -> 12).
      const mmlJax = mj.startup.document?.inputJax?.find((jax) => jax?.name === "MathML");
      if (mmlJax?.findMath && !mmlJax.__gateqaSkipAssistivePatched) {
        const originalFindMath = mmlJax.findMath.bind(mmlJax);
        mmlJax.findMath = (node) =>
          originalFindMath(node).filter((item) => {
            const startNode = item?.start?.node;
            return !startNode?.closest?.("mjx-container, mjx-assistive-mml");
          });
        mmlJax.__gateqaSkipAssistivePatched = true;
      }
    },
  },
  options: {
    // Prevent MathJax 3 TeX input jax from re-scanning inside existing math containers.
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
    startup: {
      ...(window.MathJax?.startup || {}),
      ...MATHJAX_CONFIG.startup,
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
