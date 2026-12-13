using Example.Api.Abstractions.Interfaces.Business;
using Example.Api.Abstractions.Models.Base;

namespace Example.Api.Abstractions.Models.Entities;

public class TodoEntity : TodoBase, IEntity
{
	public Guid Id { get; set; }
}