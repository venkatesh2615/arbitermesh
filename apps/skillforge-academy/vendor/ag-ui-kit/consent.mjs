export function askConsent(title, summary, action) {
  const dialog = document.createElement("dialog");
  dialog.className = "am-consent";
  dialog.setAttribute("aria-label", title);
  const form = document.createElement("form");
  form.method = "dialog";
  const heading = document.createElement("h2"), body = document.createElement("p");
  heading.textContent = title;
  body.textContent = summary;
  form.append(heading, body);
  for (const [label,value] of [["Cancel","cancel"],[action,"yes"]]) {
    const b = document.createElement("button");
    b.value = value;
    b.textContent = label;
    b.className = "btn " + (value==="yes" ? "btn-primary" : "btn-secondary");
    b.autofocus = value==="cancel";
    form.append(b);
  }
  dialog.append(form);
  document.body.append(dialog);
  return new Promise(resolve => {
    dialog.onclose = () => { dialog.remove(); resolve(dialog.returnValue==="yes"); };
    dialog.showModal();
  });
}
