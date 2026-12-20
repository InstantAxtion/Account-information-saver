import { useState } from "react";
import Icon from "./Icon";

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">;

/** Password box with a little eye button to show / hide what's typed. */
export default function PasswordInput(props: Props) {
  const [show, setShow] = useState(false);
  return (
    <span className="pwwrap">
      <input {...props} type={show ? "text" : "password"} />
      <button
        type="button"
        className="pweye"
        title={show ? "Hide password" : "Show password"}
        aria-label={show ? "Hide password" : "Show password"}
        aria-pressed={show}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.preventDefault();
          setShow(!show);
        }}
      >
        <Icon name={show ? "eyeOff" : "eye"} size={18} />
      </button>
    </span>
  );
}
