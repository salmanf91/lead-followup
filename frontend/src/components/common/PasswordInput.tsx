'use client';

import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface PasswordInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  wrapperClassName?: string;
  leftIcon?: React.ReactNode;
}

export default function PasswordInput({
  className = '',
  wrapperClassName = '',
  leftIcon,
  ...props
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className={`relative ${wrapperClassName}`}>
      {leftIcon}
      <input
        {...props}
        type={visible ? 'text' : 'password'}
        className={`${className} pe-10`}
      />
      <button
        type="button"
        onClick={() => setVisible((prev) => !prev)}
        className="absolute end-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-[#10457C] hover:bg-slate-100/80 transition"
        aria-label={visible ? 'Hide password' : 'Show password'}
        title={visible ? 'Hide password' : 'Show password'}
        tabIndex={-1}
      >
        {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
}
