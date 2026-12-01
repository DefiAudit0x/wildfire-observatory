import type { Meta, StoryObj } from "@storybook/react-vite";
import { PrimitiveExample } from "./PrimitiveExamples";
const meta = {
  title: "Foundation/DropdownMenu",
  component: PrimitiveExample,
  args: { name: "DropdownMenu", dir: "rtl" },
  render: (args, context) => <div className="ui-workshop"><PrimitiveExample {...args} dir={context.globals.direction === "ltr" ? "ltr" : "rtl"} /></div>,
} satisfies Meta<typeof PrimitiveExample>;
export default meta;
type Story = StoryObj<typeof meta>;
export const ArabicRTL: Story = { globals: { direction: "rtl" } };
export const FrenchLTR: Story = { globals: { direction: "ltr" } };
