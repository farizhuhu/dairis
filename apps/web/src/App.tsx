import { usePath } from "./router";
import { UiKit } from "./ui/UiKit";
import { Login } from "./screens/Login";
import { Survey } from "./screens/survey/Survey";
import { Quality } from "./screens/quality/Quality";
import { Workbench } from "./screens/workbench/Workbench";

export function App() {
  const path = usePath();
  switch (path) {
    case "/ui-kit": return <UiKit />;
    case "/workbench": return <Workbench />;
    case "/survey": return <Survey />;
    case "/quality": return <Quality />;
    default: return <Login />;
  }
}
