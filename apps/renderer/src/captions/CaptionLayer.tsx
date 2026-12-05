interface CaptionLayerProps {
  text: string;
}

export function CaptionLayer({ text }: CaptionLayerProps) {
  return (
    <div
      style={{
        position: 'absolute',
        bottom: 180,
        left: 72,
        right: 72,
        textAlign: 'center',
        fontSize: 36,
        fontWeight: 600,
        color: '#202033',
      }}
    >
      {text}
    </div>
  );
}
