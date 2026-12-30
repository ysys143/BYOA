import js from "@eslint/js";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  { ignores: ["dist/", "src-tauri/", "node_modules/"] },
  // 주석으로 규칙을 끄지 못하게 한다. 예외가 필요하면 이 파일에 이유와 함께 적는다.
  { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" } },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      // 도구 핸들러, 소켓, 프로세스 이벤트에서 놓친 Promise는 조용히 실패한다.
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      // 숫자를 문자열에 끼우는 것은 이 코드의 정상적인 표기다(카드 ID, 개수 문구).
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      // void를 돌려주는 화살표 축약(() => void x())은 이 코드의 관례다.
      "@typescript-eslint/no-confusing-void-expression": ["error", { ignoreArrowShorthand: true, ignoreVoidOperator: true }],
      eqeqeq: ["error", "smart"],
    },
  },
  {
    files: ["agent/runtime/**/*.ts", "server/**/*.ts", "test/**/*.ts", "vite.config.ts"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["web/**/*.{ts,tsx}", "agent/ui-react/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat.recommended, jsxA11y.flatConfigs.strict],
    languageOptions: { globals: globals.browser },
    rules: {
      // 사용자가 버튼을 눌러 연 입력칸에만 초점을 준다. 페이지를 열 때 초점을 빼앗지 않는다.
      "jsx-a11y/no-autofocus": "off",
    },
  },
  {
    // 열은 끌어 놓기 대상이다. 키보드 사용자는 같은 이동을 "상태 이동" 선택 상자로 한다.
    files: ["web/Board.tsx"],
    rules: { "jsx-a11y/no-noninteractive-element-interactions": "off" },
  },
  {
    // 화면 코드는 서버 구현을 가져오지 않는다. 공유 타입만 쓴다.
    files: ["web/**", "agent/ui-react/**", "shared/**"],
    rules: { "no-restricted-imports": ["error", { patterns: ["**/server/**", "node:*"] }] },
  },
  {
    // node:test의 test()가 돌려주는 Promise는 러너가 관리한다.
    files: ["test/**/*.ts"],
    rules: { "@typescript-eslint/no-floating-promises": ["error", { allowForKnownSafeCalls: [{ from: "package", name: "test", package: "node:test" }] }] },
  },
);
