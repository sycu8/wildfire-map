import {incidentTypes,validIncidentType,type IncidentType} from "../../../shared/incidents.ts";
import {el} from "../incidents/ui.ts";
export const categoryIcon:Record<IncidentType,string>={
  forest:"🌲",crop:"🌾",clearing:"🪵",waste:"🗑️",building:"🏠",industrial:"🏭",other:"🔥",unknown:"❔"
};
export function categoryLabel(value:string){
  const key=validIncidentType(value)?value:"unknown";
  return categoryIcon[key]+" "+incidentTypes[key][0];
}
export function categoryPicker(initial:IncidentType="unknown"){
  const group=el("fieldset",undefined,"report-category");
  group.append(el("legend","Phân loại"),el("p","Chọn theo điều bạn quan sát được. Nếu chưa rõ, chọn “Chưa xác định”.","case-muted"));
  const choices=el("div");
  for(const key of Object.keys(categoryIcon) as IncidentType[]){
    const label=el("label"),input=el("input"),icon=el("span",categoryIcon[key]);
    icon.setAttribute("aria-hidden","true");
    input.type="radio";input.name="reported_type";input.value=key;input.checked=key===initial;
    label.append(icon,el("span",incidentTypes[key][0]),input);
    choices.append(label);
  }
  group.append(choices);return group;
}
