import { usePath } from "./router";
import { UiKit } from "./ui/UiKit";
import { Login } from "./screens/Login";
import { Placeholder } from "./screens/Placeholder";
import { Workbench } from "./screens/workbench/Workbench";

export function App() {
  const path = usePath();
  switch (path) {
    case "/ui-kit": return <UiKit />;
    case "/workbench": return <Workbench />;
    case "/survey": return <Placeholder title="Caira Survey Insights" note="This screen is built in Phase 5. Surveys, replies and evaluations will appear here." />;
    case "/quality": return <Placeholder title="Quality and ROI" note="This screen is built in Phase 6. Coverage, spend and the business case will appear here." />;
    default: return <Login />;
  }
}
