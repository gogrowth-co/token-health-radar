
import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

export default {
  darkMode: ["class"],
  content: [
    "./pages/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./app/**/*.{ts,tsx}",
    "./src/**/*.{ts,tsx}",
  ],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    // 3. type scale: five fixed sizes (12, 14, 16, 20, 28), one heading size that grows with the screen (32 to 48)
    // and the display number in index.css.
    // The Tailwind names stay, several of them share a step, so a screen cannot drift past the scale.
    fontSize: {
      xs: ["0.75rem", { lineHeight: "1rem" }],
      sm: ["0.875rem", { lineHeight: "1.25rem" }],
      base: ["1rem", { lineHeight: "1.5rem" }],
      lg: ["1rem", { lineHeight: "1.5rem" }],
      xl: ["1.25rem", { lineHeight: "1.75rem" }],
      "2xl": ["1.25rem", { lineHeight: "1.75rem" }],
      "3xl": ["1.75rem", { lineHeight: "2rem", letterSpacing: "-0.02em" }],
      "4xl": ["clamp(2rem, 1.25rem + 3.2vw, 3rem)", { lineHeight: "1.06", letterSpacing: "-0.035em" }],
      "5xl": ["clamp(2rem, 1.25rem + 3.2vw, 3rem)", { lineHeight: "1.06", letterSpacing: "-0.035em" }],
      "6xl": ["clamp(2rem, 1.25rem + 3.2vw, 3rem)", { lineHeight: "1.06", letterSpacing: "-0.035em" }],
      "7xl": ["clamp(2rem, 1.25rem + 3.2vw, 3rem)", { lineHeight: "1.06", letterSpacing: "-0.035em" }],
      "8xl": ["clamp(2rem, 1.25rem + 3.2vw, 3rem)", { lineHeight: "1.06", letterSpacing: "-0.035em" }],
      "9xl": ["clamp(2rem, 1.25rem + 3.2vw, 3rem)", { lineHeight: "1.06", letterSpacing: "-0.035em" }],
    },
    extend: {
      fontFamily: {
        sans: ["Archivo", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      // 2. grid: the half steps that fall off the 4 px grid snap onto it
      spacing: {
        "0.5": "0.25rem",
        "1.5": "0.5rem",
        "2.5": "0.75rem",
        "3.5": "1rem",
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))"
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))"
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))"
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))"
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))"
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))"
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))"
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          'primary-foreground': "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          'accent-foreground': "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))"
        },
        // Custom colors for token health scores
        success: "hsl(var(--score-healthy))",
        warning: "hsl(var(--score-risk))",
        danger: "hsl(var(--score-critical))",
        info: "hsl(var(--primary))",
        tone: "hsl(var(--tone) / <alpha-value>)",
        surface2: "hsl(var(--surface-2))",
        ember: "hsl(var(--data-accent))",
      },
      borderRadius: {
        DEFAULT: "0.5rem",
        lg: "var(--radius)",
        md: "calc(var(--radius) - 4px)",
        sm: "calc(var(--radius) - 8px)",
        xl: "1.5rem",
        "2xl": "2rem",
        "3xl": "2rem"
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        "pulse-slow": {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.5' },
        },
        "progress-fill": {
          '0%': { width: '0%' },
          '100%': { width: '100%' },
        }
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "pulse-slow": "pulse-slow 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
        "progress-fill": "progress-fill 3s ease-in-out forwards",
      },
      backgroundImage: {
        'gradient-radial': 'radial-gradient(var(--tw-gradient-stops))',
      },
    },
  },
  plugins: [tailwindcssAnimate],
} satisfies Config;
