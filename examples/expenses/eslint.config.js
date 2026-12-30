import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  { ignores: ["node_modules/"] },
  // 주석으로 규칙을 끄지 못하게 한다. 예외가 필요하면 이 파일에 이유와 함께 적는다.
  { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" } },
  {
    files: ["**/*.ts"],
    extends: [js.configs.recommended, tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: { globals: globals.node, parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      // 도구 핸들러, 소켓, 프로세스 이벤트에서 놓친 Promise는 조용히 실패한다.
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      // 금액과 개수를 문자열에 끼우는 것은 이 코드의 정상적인 표기다.
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      // void를 돌려주는 화살표 축약(() => void x())은 이 코드의 관례다.
      "@typescript-eslint/no-confusing-void-expression": ["error", { ignoreArrowShorthand: true, ignoreVoidOperator: true }],
      eqeqeq: ["error", "smart"],
    },
  },
  {
    // 화면은 빌드 없이 브라우저가 그대로 읽는다.
    files: ["public/**/*.js"],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.browser },
    rules: { eqeqeq: ["error", "smart"] },
  },
  {
    // node:test의 test()가 돌려주는 Promise는 러너가 관리한다.
    files: ["test/**/*.ts"],
    rules: { "@typescript-eslint/no-floating-promises": ["error", { allowForKnownSafeCalls: [{ from: "package", name: "test", package: "node:test" }] }] },
  },
);
