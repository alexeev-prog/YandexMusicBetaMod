import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@ui/components/ui/accordion";
import { cn } from "@ui/lib/utils";
import { useId } from "react";

export function ExpandableCard(props: {
  opened?: boolean | undefined;
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  titleClassName?: string | undefined;
  contentClassName?: string | undefined;
  className?: string | undefined;
}) {
  const id = useId();

  return (
    <Accordion
      type="single"
      collapsible
      className={cn(
        "bg-card/70 border-border/50 mx-3 my-1.5 flex flex-col rounded-lg border px-3 shadow-sm backdrop-blur-sm",
        props.className,
      )}
      defaultValue={props.opened ? id : undefined}
    >
      <AccordionItem value={id} className="border-b-0">
        <AccordionTrigger
          className={cn(
            "hover:text-foreground/80 text-foreground text-sm w-full font-semibold cursor-pointer py-3",
            props.titleClassName,
          )}
        >
          <div className="flex items-center gap-3 px-2">
            {props.icon && <span className="text-muted-foreground shrink-0">{props.icon}</span>}
            <span>{props.title}</span>
          </div>
        </AccordionTrigger>
        <AccordionContent className={cn("flex flex-col gap-3 pb-3", props.contentClassName)}>
          {props.children}
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}

export default ExpandableCard;
